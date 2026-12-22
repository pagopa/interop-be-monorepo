import { constants } from "http2";
import { ApiError } from "pagopa-interop-models";

const detectionStatuses: ReadonlyMap<string, number> = new Map([
  ["unauthorizedError", constants.HTTP_STATUS_FORBIDDEN],
  ["bardsAiUnavailable", constants.HTTP_STATUS_SERVICE_UNAVAILABLE],
]);

export const detectionErrorMapper = (error: ApiError<string>): number =>
  detectionStatuses.get(error.code) ??
  constants.HTTP_STATUS_INTERNAL_SERVER_ERROR;

export const invalidRequestBodyErrorMapper = (): number =>
  constants.HTTP_STATUS_BAD_REQUEST;
