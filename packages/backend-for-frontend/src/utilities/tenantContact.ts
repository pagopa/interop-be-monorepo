import { AxiosError, isAxiosError } from "axios";
import { tenantApi } from "pagopa-interop-api-clients";
import { Logger } from "pagopa-interop-commons";

import { TenantProcessClient } from "../clients/clientsProvider.js";
import { Headers } from "./context.js";

// Zodios diagnostics can contain the request or response body, including the address.
export function tenantContactRequestError(error: unknown): Error {
  const message = "Tenant contact request failed";
  return isAxiosError(error) && error.response
    ? new AxiosError(message, undefined, undefined, undefined, error.response)
    : new Error(message);
}

// A multi-tenant view can still be rendered when a contact is unavailable.
const omitUnavailableTenantContact =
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

/**
 * Reads a tenant contact that is optional for the view being built.
 * Absent (404) or unavailable (5xx, no response) contacts resolve to undefined;
 * other failures are rethrown without the request or response body.
 */
export const getOptionalTenantContact = (
  tenantProcessClient: TenantProcessClient,
  tenantId: string,
  { headers, logger }: { headers: Headers; logger: Logger }
): Promise<tenantApi.TenantContactMail | undefined> =>
  tenantProcessClient.tenant
    .getTenantContact({ params: { tenantId }, headers })
    .catch(omitUnavailableTenantContact(logger));
