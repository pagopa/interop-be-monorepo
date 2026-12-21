import {
  AutoModelForTokenClassification,
  AutoTokenizer,
  env,
} from "@huggingface/transformers";
import { resolve } from "node:path";
import { z } from "zod";

import {
  BARDS_AI_CONFIG,
  BARDS_AI_RUNTIME_ENV,
} from "../../config/bardsAiConfig.js";
import {
  bardsAiInferenceFailed,
  bardsAiInitializationFailed,
} from "../../model/errors.js";
import { BardsAiDecoder, type NativeEntity } from "./decoder.js";

const modelConfigSchema = z.object({
  id2label: z.record(
    z.string().regex(/^(?:0|[1-9][0-9]*)$/u),
    z.string().min(1)
  ),
});

function readModelLabels(config: unknown): readonly string[] {
  const { id2label } = modelConfigSchema.parse(config);
  const labels = Object.values(id2label);
  if (
    labels.length === 0 ||
    !Object.keys(id2label).every((key, index) => key === String(index))
  ) {
    throw bardsAiInitializationFailed();
  }
  return labels;
}

type BardsAiModel = Readonly<{
  analyzeText(text: string): Promise<readonly NativeEntity[]>;
}>;

export async function bardsAiAdapterBuilder({
  modelRoot,
}: Readonly<{ modelRoot: string }>): Promise<BardsAiModel> {
  let model:
    | Awaited<
        ReturnType<typeof AutoModelForTokenClassification.from_pretrained>
      >
    | undefined;
  try {
    // Transformers.js shares this runtime policy across the process.
    Object.assign(env, BARDS_AI_RUNTIME_ENV);
    // Absolute per-instance path avoids changing Transformers' global localModelPath.
    const modelPath = resolve(modelRoot, BARDS_AI_CONFIG.modelId);
    const tokenizer = await AutoTokenizer.from_pretrained(
      modelPath,
      BARDS_AI_CONFIG.tokenizerOptions
    );
    model = await AutoModelForTokenClassification.from_pretrained(
      modelPath,
      BARDS_AI_CONFIG.modelOptions
    );

    const decoder = new BardsAiDecoder({
      vocabulary: tokenizer.get_vocab(),
      model,
      labels: readModelLabels(model.config),
    });
    return {
      async analyzeText(text: string): Promise<readonly NativeEntity[]> {
        try {
          const tokenIds = tokenizer.encode(text, {
            add_special_tokens: false,
          });
          if (tokenIds.length > BARDS_AI_CONFIG.tokenBudget) {
            throw bardsAiInferenceFailed();
          }

          return await decoder.predict(text, tokenIds);
        } catch {
          // Dependency errors may include source text and raw diagnostics.
          throw bardsAiInferenceFailed();
        }
      },
    };
  } catch {
    try {
      await model?.dispose();
    } catch {
      // Keep cleanup diagnostics out of the sanitized initialization error.
    }
    throw bardsAiInitializationFailed();
  }
}
