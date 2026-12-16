/**
 * Errors of the remediation job. Messages carry only technical identifiers
 * (domain, stream, version, field paths), never payload values or rules.
 */
export class RemediationError extends Error {
  constructor(
    public readonly code: string,
    message: string
  ) {
    super(message);
    this.name = "RemediationError";
  }
}

export const inputValidationError = (issues: string[]): RemediationError =>
  new RemediationError(
    "inputValidationError",
    `Invalid remediation input: ${issues.join("; ")}`
  );

export const nonIdempotentRulesError = (): RemediationError =>
  new RemediationError(
    "nonIdempotentRulesError",
    "The rules are not idempotent: applying them again changes the result"
  );

export const unknownEventTypeError = (
  domain: string,
  streamId: string,
  version: number,
  type: string,
  eventVersion: number
): RemediationError =>
  new RemediationError(
    "unknownEventTypeError",
    `No codec for event ${type} v${eventVersion} in ${domain} stream ${streamId} at version ${version}`
  );

export const eventDecodingError = (
  domain: string,
  streamId: string,
  version: number,
  type: string
): RemediationError =>
  new RemediationError(
    "eventDecodingError",
    `Cannot decode event ${type} in ${domain} stream ${streamId} at version ${version}`
  );

export const stateReconstructionError = (
  domain: string,
  streamId: string,
  version: number,
  reason: string
): RemediationError =>
  new RemediationError(
    "stateReconstructionError",
    `Cannot reconstruct the state of ${domain} stream ${streamId} at version ${version}: ${reason}`
  );

export const verificationError = (
  domain: string,
  streamId: string,
  reason: string
): RemediationError =>
  new RemediationError(
    "verificationError",
    `Verification failed for ${domain} stream ${streamId}: ${reason}`
  );

export const maxAttemptsExceededError = (
  domain: string,
  streamId: string,
  attempts: number
): RemediationError =>
  new RemediationError(
    "maxAttemptsExceededError",
    `Stream ${streamId} of ${domain} not remediated after ${attempts} attempts`
  );

/**
 * Describes an error without risking to log payload values: only our own
 * errors keep their message, the others are reduced to name and code.
 */
export const describeSafely = (error: unknown): string => {
  if (error instanceof RemediationError) {
    return `${error.code}: ${error.message}`;
  }
  if (error instanceof Error) {
    const code = (error as { code?: unknown }).code;
    return `${error.name}${typeof code === "string" ? ` (${code})` : ""}`;
  }
  return "unknown error";
};
