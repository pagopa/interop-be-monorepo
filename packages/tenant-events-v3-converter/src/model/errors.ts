import { InternalError } from "pagopa-interop-models";

export const conversionErrorCode = {
  versionGap: "versionGap",
  unsupportedEvent: "unsupportedEvent",
  missingState: "missingState",
  unexpectedCreation: "unexpectedCreation",
  tenantIdMismatch: "tenantIdMismatch",
  missingTenant: "missingTenant",
  contactTie: "contactTie",
  missingTargetContactId: "missingTargetContactId",
  targetConflict: "targetConflict",
} as const;
export type ConversionErrorCode =
  (typeof conversionErrorCode)[keyof typeof conversionErrorCode];

export class TenantEventsV3ConverterError extends InternalError<ConversionErrorCode> {
  constructor({ code, detail }: { code: ConversionErrorCode; detail: string }) {
    super({ code, detail });
  }
}

/**
 * An anomaly that blocks the conversion of the stream. The detail carries
 * only identifiers and categories: never addresses or payloads.
 */
export function conversionBlocked(
  code: ConversionErrorCode,
  sequenceNum: string,
  streamId: string,
  detail: string
): TenantEventsV3ConverterError {
  return new TenantEventsV3ConverterError({
    code,
    detail: `Conversion blocked at sequence_num ${sequenceNum} (stream ${streamId}): ${code} - ${detail}`,
  });
}
