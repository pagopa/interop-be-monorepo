import {
  ApiError,
  InternalError,
  makeApiProblemBuilder,
} from "pagopa-interop-models";

export function piiRecognitionFailed(): InternalError<"piiRecognitionFailed"> {
  return new InternalError({
    code: "piiRecognitionFailed",
    detail: "PII recognition failed",
  });
}

export function piiTokenizationFailed(): InternalError<"piiTokenizationFailed"> {
  return new InternalError({
    code: "piiTokenizationFailed",
    detail: "PII tokenization failed",
  });
}

export function invalidDetectionResponse(): InternalError<"invalidDetectionResponse"> {
  return new InternalError({
    code: "invalidDetectionResponse",
    detail: "Invalid detection response",
  });
}

export function bardsAiInitializationFailed(): InternalError<"bardsAiInitializationFailed"> {
  return new InternalError({
    code: "bardsAiInitializationFailed",
    detail: "BardsAI initialization failed",
  });
}

export function bardsAiInferenceFailed(): InternalError<"bardsAiInferenceFailed"> {
  return new InternalError({
    code: "bardsAiInferenceFailed",
    detail: "BardsAI inference failed",
  });
}

const errorCodes = {
  detectionFailed: "0002",
  bardsAiUnavailable: "0003",
} as const;

type ErrorCodes = keyof typeof errorCodes;

export function bardsAiUnavailable(): ApiError<"bardsAiUnavailable"> {
  return new ApiError({
    code: "bardsAiUnavailable",
    title: "NLP temporarily unavailable",
    detail: "PII detection temporarily unavailable",
  });
}

export const makeApiProblem = makeApiProblemBuilder(errorCodes, {
  forceGenericProblemOn500: true,
});

export function detectionFailed(): ApiError<ErrorCodes> {
  return new ApiError({
    code: "detectionFailed",
    title: "Detection failed",
    detail: "PII detection failed",
  });
}

export function invalidRequestBody(): ApiError<ErrorCodes> {
  return new ApiError({
    code: "detectionFailed",
    title: "Invalid request body",
    detail: "Invalid JSON request body",
  });
}
