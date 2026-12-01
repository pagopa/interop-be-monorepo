import { InternalError } from "pagopa-interop-models";

// Capability errors stay internal. A domain caller must translate them into its
// ApiError factories before exposing an HTTP Problem.
export function personalDataPreventionUnavailable(): InternalError<"PERSONAL_DATA_PREVENTION_UNAVAILABLE"> {
  return new InternalError({
    code: "PERSONAL_DATA_PREVENTION_UNAVAILABLE",
    detail: "Personal data prevention unavailable",
  });
}

export function personalDataRejected(): InternalError<"PERSONAL_DATA_REJECTED"> {
  return new InternalError({
    code: "PERSONAL_DATA_REJECTED",
    detail: "Personal data rejected",
  });
}
