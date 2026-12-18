import { DetectionRequest, DetectionResponse } from "../model/contracts.js";
import { detectCategories } from "./recognizers.js";

// eslint-disable-next-line @typescript-eslint/explicit-function-return-type
export function detectionServiceBuilder() {
  return {
    async detect(request: DetectionRequest): Promise<DetectionResponse> {
      return {
        results: request.fields.map(({ fieldId, text }) => ({
          fieldId,
          detectedCategories: text === "" ? [] : detectCategories(text),
        })),
      };
    },
  };
}

export type DetectionService = ReturnType<typeof detectionServiceBuilder>;
