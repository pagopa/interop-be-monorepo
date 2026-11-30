import { AxiosError, isAxiosError } from "axios";
import { Logger } from "pagopa-interop-commons";

// Zodios diagnostics can contain the request or response body, including the address.
export function tenantContactRequestError(error: unknown): Error {
  const message = "Tenant contact request failed";
  return isAxiosError(error) && error.response
    ? new AxiosError(message, undefined, undefined, undefined, error.response)
    : new Error(message);
}

// A multi-tenant view can still be rendered when a contact is unavailable.
export const omitUnavailableTenantContact =
  (logger: Logger) =>
  (error: unknown): undefined => {
    if (!isAxiosError(error)) {
      throw tenantContactRequestError(error);
    }
    const response = error.response;
    if (response?.status === 404) {
      return undefined;
    }
    if (response && response.status < 500) {
      throw tenantContactRequestError(error);
    }
    logger.warn(
      `Unable to read tenant contact: ${response?.status ?? "no response"}`
    );
    return undefined;
  };
