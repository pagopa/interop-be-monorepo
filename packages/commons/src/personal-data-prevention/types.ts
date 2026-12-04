import { CorrelationId } from "pagopa-interop-models";
import { z } from "zod";

import { AppContext, WithLogger } from "../context/context.js";
import { PiiCategory } from "./categories.js";
export const PersonalDataRejection = z.object({
  violations: z
    .array(
      z.object({
        fieldId: z.string().min(1),
        detectedCategories: z.array(PiiCategory).min(1),
      })
    )
    .min(1),
});
export type PersonalDataRejection = z.infer<typeof PersonalDataRejection>;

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

// Read only the dedicated metadata; unrelated properties are never retained.
export function readPersonalDataRejection(
  value: unknown
): PersonalDataRejection | undefined {
  try {
    const parsed = PersonalDataRejection.safeParse(value);
    return parsed.success ? parsed.data : undefined;
  } catch {
    return undefined;
  }
}
