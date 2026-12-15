import {
  ApiError,
  InternalError,
  ServiceName,
  serviceErrorCode,
} from "pagopa-interop-models";

import { PersonalDataRejection, readPersonalDataRejection } from "./types.js";

// Capability errors stay internal. assertPersonalDataAllowed translates them
// into personalDataRejectedApiError before an HTTP Problem is exposed.
export function personalDataPreventionUnavailable(): InternalError<"PERSONAL_DATA_PREVENTION_UNAVAILABLE"> {
  return new InternalError({
    code: "PERSONAL_DATA_PREVENTION_UNAVAILABLE",
    detail: "Personal data prevention unavailable",
  });
}

export type PersonalDataRejected = InternalError<"PERSONAL_DATA_REJECTED"> &
  Partial<PersonalDataRejection>;

export function personalDataRejected(payload?: unknown): PersonalDataRejected {
  const error = new InternalError({
    code: "PERSONAL_DATA_REJECTED" as const,
    detail: "Personal data rejected",
  });
  const rejection = readPersonalDataRejection(payload);
  return rejection ? Object.assign(error, rejection) : error;
}

// Every process using the prevention maps "personalDataRejected" to its own
// numeric code in its error-code map (commons/src/errors/<process>Errors.ts).
export function personalDataRejectedApiError(
  rejection?: PersonalDataRejection
): ApiError<"personalDataRejected"> {
  return new ApiError({
    code: "personalDataRejected",
    title: "Personal data rejected",
    detail: "The submitted text contains personal data",
    ...(rejection && {
      problemErrors: rejection.violations.map((violation) => ({
        code: "personalDataRejected" as const,
        detail: "The submitted text contains personal data",
        fieldId: violation.fieldId,
        detectedCategories: [...violation.detectedCategories],
      })),
    }),
  });
}

// Full Problem error code of a process rejection, e.g. "001-0079" for Catalog.
export function personalDataRejectedCode(
  service: ServiceName,
  errorCodes: { personalDataRejected: string }
): string {
  return `${serviceErrorCode[service]}-${errorCodes.personalDataRejected}`;
}
