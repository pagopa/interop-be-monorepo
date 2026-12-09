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

/**
 * An anomaly that blocks the conversion of the stream. The message carries
 * only identifiers and categories: never addresses or payloads.
 */
export class ConversionError extends Error {
  constructor(
    public readonly code: ConversionErrorCode,
    public readonly sequenceNum: string,
    public readonly streamId: string,
    detail: string
  ) {
    super(
      `Conversion blocked at sequence_num ${sequenceNum} (stream ${streamId}): ${code} - ${detail}`
    );
    this.name = "ConversionError";
  }
}
