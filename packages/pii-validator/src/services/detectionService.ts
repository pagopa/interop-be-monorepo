import type { bardsAiAdapterBuilder } from "./bardsAi/model.js";

import { DetectionRequest, DetectionResponse } from "../model/contracts.js";
import { bardsAiInferenceFailed, bardsAiUnavailable } from "../model/errors.js";
import { detectCategories } from "./recognizers.js";

// Cooperative budget checked between fields; an active inference is allowed to settle.
const NLP_BATCH_BUDGET_MS = 2_500;

// eslint-disable-next-line @typescript-eslint/explicit-function-return-type
export function detectionServiceBuilder(
  model?: Awaited<ReturnType<typeof bardsAiAdapterBuilder>>
) {
  let nlpBusy = false;
  return {
    async detect(
      request: DetectionRequest,
      signal?: AbortSignal
    ): Promise<DetectionResponse> {
      // Leave headroom before the current Catalog transport timeout (3 s).
      const deadline = performance.now() + NLP_BATCH_BUDGET_MS;
      const ensureNlpBudget = (): void => {
        if (signal?.aborted || performance.now() >= deadline) {
          throw bardsAiUnavailable();
        }
      };
      const results = request.fields.map(({ fieldId, text }) => ({
        fieldId,
        detectedCategories: text === "" ? [] : detectCategories(text),
      }));
      if (
        !model ||
        results.some(
          ({ detectedCategories }) => detectedCategories.length > 0
        ) ||
        request.fields.every(({ text }) => text === "")
      ) {
        return { results };
      }
      if (nlpBusy) throw bardsAiUnavailable();
      ensureNlpBudget();
      nlpBusy = true;
      try {
        const nlpResults: DetectionResponse["results"] = [];
        for (const { fieldId, text } of request.fields) {
          ensureNlpBudget();
          let foundName = false;
          if (text !== "") {
            try {
              foundName = (await model.analyzeText(text)).some(
                ({ label }) => label === "PERSON_NAME"
              );
            } catch {
              throw bardsAiInferenceFailed();
            }
          }
          nlpResults.push({
            fieldId,
            detectedCategories: foundName ? ["PERSON_NAME"] : [],
          });
        }
        ensureNlpBudget();
        return { results: nlpResults };
      } finally {
        // A caller disconnect does not cancel the underlying ONNX invocation.
        nlpBusy = false;
      }
    },
  };
}

export type DetectionService = ReturnType<typeof detectionServiceBuilder>;
