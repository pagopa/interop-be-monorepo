import { randomUUID } from "crypto";
import {
  getMockAttribute,
  getMockAuthData,
  getMockContext,
  getMockTenant,
} from "pagopa-interop-commons-test";
import { AttributeKind, Tenant, attributeKind } from "pagopa-interop-models";
import { match } from "ts-pattern";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { config } from "../../src/config/config.js";
import {
  addOneAttribute,
  addOneTenant,
  attributeRegistryService,
  detectionTransport,
  postgresDB,
  prevention,
} from "../integrationUtils.js";

const eventCount = async (): Promise<number> => {
  const { count } = await postgresDB.one<{ count: string }>(
    "SELECT COUNT(*) AS count FROM attribute.events"
  );
  return Number(count);
};

const name = "Registered healthcare provider";
const description = "The party is registered as a healthcare provider";
const code = "registered-healthcare-provider";

const addCertifierTenant = async (): Promise<Tenant> => {
  const tenant: Tenant = {
    ...getMockTenant(),
    features: [{ type: "PersistentCertifier", certifierId: randomUUID() }],
  };
  await addOneTenant(tenant);
  return tenant;
};

const createAttribute = (
  kind: AttributeKind,
  tenant: Tenant
): Promise<unknown> => {
  const context = getMockContext({ authData: getMockAuthData(tenant.id) });
  return match(kind)
    .with(attributeKind.declared, () =>
      attributeRegistryService.createDeclaredAttribute(
        { name, description },
        context
      )
    )
    .with(attributeKind.verified, () =>
      attributeRegistryService.createVerifiedAttribute(
        { name, description },
        context
      )
    )
    .with(attributeKind.certified, () =>
      attributeRegistryService.createCertifiedAttribute(
        { name, description, code },
        context
      )
    )
    .with(attributeKind.certifiedDiscrete, () =>
      attributeRegistryService.createCertifiedDiscreteAttribute(
        { name, description, code },
        context
      )
    )
    .exhaustive();
};

describe.each(Object.values(attributeKind))(
  "%s attribute personal data prevention",
  (kind) => {
    const originalFlag = config.featureFlagPersonalDataPrevention;
    beforeEach(() => {
      config.featureFlagPersonalDataPrevention = true;
    });
    afterEach(() => {
      config.featureFlagPersonalDataPrevention = originalFlag;
    });

    it("checks the name and the description before persisting", async () => {
      const tenant = await addCertifierTenant();
      const before = await eventCount();

      await createAttribute(kind, tenant);

      expect(prevention.assertAllowed).toHaveBeenCalledExactlyOnceWith(
        {
          fields: [
            { fieldId: "name", text: name },
            { fieldId: "description", text: description },
          ],
        },
        expect.anything()
      );
      expect(await eventCount()).toBe(before + 1);
    });

    it("writes no events when personal data is detected", async () => {
      const tenant = await addCertifierTenant();
      detectionTransport.mockResolvedValueOnce({
        results: [
          { fieldId: "name", detectedCategories: [] },
          { fieldId: "description", detectedCategories: ["EMAIL_ADDRESS"] },
        ],
      });
      const before = await eventCount();

      await expect(createAttribute(kind, tenant)).rejects.toMatchObject({
        code: "personalDataRejected",
      });

      expect(await eventCount()).toBe(before);
    });

    it("does not check the texts of a duplicate attribute", async () => {
      const tenant = await addCertifierTenant();
      await addOneAttribute({ ...getMockAttribute(kind), name });

      await expect(createAttribute(kind, tenant)).rejects.toMatchObject({
        code: "attributeDuplicate",
      });

      expect(prevention.assertAllowed).not.toHaveBeenCalled();
    });
  }
);
