import {
  AutoModelForTokenClassification,
  AutoTokenizer,
  env,
} from "@huggingface/transformers";
import { resolve } from "node:path";

import { BARDS_AI_CONFIG } from "../../config/bardsAiConfig.js";
import {
  bardsAiInferenceFailed,
  bardsAiInitializationFailed,
} from "../../model/errors.js";
import { BardsAiDecoder } from "./decoder.js";

// Native model labels and UTF-16 spans only: not the public PiiCategory vocabulary.
export type NativeEntity = Readonly<{
  start: number;
  end: number;
  label: string;
}>;
export type BardsAiModel = Readonly<{
  analyzeText(text: string): Promise<readonly NativeEntity[]>;
}>;

export async function bardsAiAdapterBuilder({
  modelRoot,
}: Readonly<{ modelRoot: string }>): Promise<BardsAiModel> {
  try {
    env.allowRemoteModels = false;
    env.allowLocalModels = true;
    env.useBrowserCache = false;
    env.useFSCache = false;
    // Absolute per-instance path avoids changing Transformers' global localModelPath.
    const modelPath = resolve(modelRoot, BARDS_AI_CONFIG.modelId);
    const [rawTokenizer, rawModel] = await Promise.all([
      AutoTokenizer.from_pretrained(
        modelPath,
        BARDS_AI_CONFIG.tokenizerOptions
      ),
      AutoModelForTokenClassification.from_pretrained(
        modelPath,
        BARDS_AI_CONFIG.modelOptions
      ),
    ]);
    type DecoderOptions = ConstructorParameters<typeof BardsAiDecoder>[0];
    const tokenizer = rawTokenizer as unknown as DecoderOptions["tokenizer"];
    const decoder = new BardsAiDecoder({
      tokenizer,
      model: rawModel as unknown as DecoderOptions["model"],
    });
    return {
      async analyzeText(text: string): Promise<readonly NativeEntity[]> {
        try {
          const tokenCount = tokenizer.encode(text, {
            add_special_tokens: false,
          }).length;
          if (tokenCount > BARDS_AI_CONFIG.tokenBudget) {
            throw bardsAiInferenceFailed();
          }

          return (await decoder.predict(text)).map(({ start, end, label }) => ({
            start,
            end,
            label,
          }));
        } catch {
          // Dependency errors may include source text and raw diagnostics.
          throw bardsAiInferenceFailed();
        }
      },
    };
  } catch {
    throw bardsAiInitializationFailed();
  }
}
