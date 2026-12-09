import { constants } from "http2";
import { ApiError } from "pagopa-interop-models";

export const detectionErrorMapper = (error: ApiError<string>): number =>
  error.code === "unauthorizedError"
    ? constants.HTTP_STATUS_FORBIDDEN
    : constants.HTTP_STATUS_INTERNAL_SERVER_ERROR;

export const invalidRequestBodyErrorMapper = (): number =>
  constants.HTTP_STATUS_BAD_REQUEST;
