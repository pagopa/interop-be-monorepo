import { DetectionRequest, DetectionResponse } from "../model/contracts.js";

export interface PiiSuspects {
  correlationId: string;
  fields: Array<{
    text: string;
    detectedCategories: DetectionResponse["results"][number]["detectedCategories"];
  }>;
}

export function makePiiSuspects(
  request: DetectionRequest,
  validatedResponse: DetectionResponse,
  correlationId: string
): PiiSuspects | undefined {
  const fields = validatedResponse.results.flatMap((result, index) =>
    result.detectedCategories.length > 0
      ? [
          {
            text: request.fields[index].text,
            detectedCategories: [...result.detectedCategories],
          },
        ]
      : []
  );
  return fields.length > 0 ? { correlationId, fields } : undefined;
}
