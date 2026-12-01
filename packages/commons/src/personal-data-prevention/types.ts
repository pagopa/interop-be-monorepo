export type DetectionRequest = {
  fields: Array<{ fieldId: string; text: string }>;
};
export type DetectionContext = { correlationId: string; token: string };
export type DetectionResponse = {
  results: Array<{ fieldId: string; detectedCategories: string[] }>;
};

// Internal trusted boundary: implementations return a validated, complete batch.
export type DetectionTransport = (
  request: DetectionRequest,
  context: DetectionContext
) => Promise<DetectionResponse>;

export interface PersonalDataPrevention {
  assertAllowed(
    request: DetectionRequest,
    context: DetectionContext
  ): Promise<void>;
}
