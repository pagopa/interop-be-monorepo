import { tenantApi } from "pagopa-interop-api-clients";
import { genericLogger } from "pagopa-interop-commons";
import { generateId, TenantId } from "pagopa-interop-models";
import { describe, expect, it, vi } from "vitest";

import { TenantProcessClient } from "../src/clients/clientsProvider.js";
import { Headers } from "../src/utilities/context.js";
import { getOptionalTenantContact } from "../src/utilities/tenantContact.js";

const warn = vi.fn();
const logger = { ...genericLogger, warn };
const headers = {} as Headers;
const tenantId = generateId<TenantId>();

const readContact = (
  getTenantContact: () => Promise<tenantApi.TenantContactMail>
): Promise<tenantApi.TenantContactMail | undefined> =>
  getOptionalTenantContact(
    { tenant: { getTenantContact } } as unknown as TenantProcessClient,
    tenantId,
    { headers, logger }
  );

const failWith = (error: unknown) => (): Promise<never> =>
  Promise.reject(error);

describe("optional tenant contact", () => {
  it("returns the contact and forwards the caller headers", async () => {
    const contact: tenantApi.TenantContactMail = {
      address: "contact@example.org",
    };
    const getTenantContact = vi.fn().mockResolvedValue(contact);

    await expect(readContact(getTenantContact)).resolves.toEqual(contact);
    expect(getTenantContact).toHaveBeenCalledWith({
      params: { tenantId },
      headers,
    });
  });

  it("propagates a role or authentication failure", async () => {
    for (const status of [401, 403]) {
      await expect(
        readContact(failWith({ isAxiosError: true, response: { status } }))
      ).rejects.toEqual(expect.objectContaining({ response: { status } }));
    }
  });

  it("omits an absent contact", async () => {
    await expect(
      readContact(failWith({ isAxiosError: true, response: { status: 404 } }))
    ).resolves.toBeUndefined();
  });

  it.each([500, 503, undefined])(
    "omits unavailable contacts (%s) without logging the address",
    async (status) => {
      warn.mockClear();
      const address = "contact@example.org";
      await expect(
        readContact(
          failWith({
            isAxiosError: true,
            message: address,
            response: status ? { status, data: address } : undefined,
          })
        )
      ).resolves.toBeUndefined();
      expect(warn).toHaveBeenCalledOnce();
      expect(warn).toHaveBeenCalledWith(
        `Unable to read tenant contact: ${status ?? "no response"}`
      );
    }
  );

  it("sanitizes client validation failures", async () => {
    await expect(
      readContact(failWith(new Error("contact@example.org")))
    ).rejects.toThrow("Tenant contact request failed");
  });
});
