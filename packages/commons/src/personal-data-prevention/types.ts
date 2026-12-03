import { CorrelationId } from "pagopa-interop-models";

import { AppContext, WithLogger } from "../context/context.js";
import { PiiCategory } from "./categories.js";

export type DetectionRequest = {
  fields: Array<{ fieldId: string; text: string }>;
};
export type DetectionContext = { correlationId: CorrelationId; token: string };
export type DetectionResponse = {
  results: Array<{ fieldId: string; detectedCategories: PiiCategory[] }>;
};

// Internal trusted boundary: implementations return a validated, complete batch.
export type DetectionTransport = (
  request: DetectionRequest,
  context: DetectionContext
) => Promise<DetectionResponse>;

export interface PersonalDataPrevention {
  assertAllowed(
    request: DetectionRequest,
    context: WithLogger<Pick<AppContext, "correlationId">>
  ): Promise<void>;
}
