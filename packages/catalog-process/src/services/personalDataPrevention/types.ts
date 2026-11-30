import { piiValidatorApi } from "pagopa-interop-api-clients";

type DetectionRequest = piiValidatorApi.DetectionRequest;
type DetectionContext = { correlationId: string };
export type DetectionTransport = (
  request: DetectionRequest,
  context: DetectionContext
) => Promise<unknown>;
export type PreventionPolicy = (
  category: piiValidatorApi.PiiCategory
) => boolean;

export interface PersonalDataPrevention {
  assertAllowed(
    request: DetectionRequest,
    context: DetectionContext
  ): Promise<void>;
}
