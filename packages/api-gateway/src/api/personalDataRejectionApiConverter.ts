import { projectPersonalDataRejectionProblem } from "pagopa-interop-api-clients";
import {
  attributeRegistryErrorCodes,
  personalDataRejectedCode,
} from "pagopa-interop-commons";
import { ApiError, serviceName } from "pagopa-interop-models";

import { ErrorCodes, personalDataRejected } from "../models/errors.js";

const attributeRejectionCode = personalDataRejectedCode(
  serviceName.ATTRIBUTE_REGISTRY_PROCESS,
  attributeRegistryErrorCodes
);
const attributePublicFields = new Map([
  ["name", "name"],
  ["description", "description"],
]);

// The API Gateway does not forward Problems from other services, so the
// rejection is rebuilt here with public field names and no submitted text.
export function toAttributePersonalDataRejectedError(
  error: unknown
): ApiError<ErrorCodes> | undefined {
  try {
    const rejection = projectPersonalDataRejectionProblem(
      error,
      attributePublicFields,
      attributeRejectionCode
    );
    return (
      rejection &&
      personalDataRejected(rejection.errors?.map(({ detail }) => detail))
    );
  } catch {
    return undefined;
  }
}
