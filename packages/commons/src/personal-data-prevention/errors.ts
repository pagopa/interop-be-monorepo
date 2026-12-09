import { InternalError } from "pagopa-interop-models";

import { PersonalDataRejection, readPersonalDataRejection } from "./types.js";

// Capability errors stay internal. A domain caller must translate them into its
// ApiError factories before exposing an HTTP Problem.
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
