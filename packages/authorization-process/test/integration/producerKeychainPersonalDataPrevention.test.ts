import { authorizationApi } from "pagopa-interop-api-clients";
import {
  getMockAuthData,
  getMockContext,
  getMockProducerKeychain,
} from "pagopa-interop-commons-test";
import { generateId, ProducerKeychain, TenantId } from "pagopa-interop-models";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { config } from "../../src/config/config.js";
import {
  addOneProducerKeychain,
  authorizationService,
  detectionTransport,
  postgresDB,
  prevention,
} from "../integrationUtils.js";

const eventCount = async (): Promise<number> => {
  const { count } = await postgresDB.one<{ count: string }>(
    'SELECT COUNT(*) AS count FROM "authorization".events'
  );
  return Number(count);
};

const name = "Billing keychain";
const description = "Keychain used by the billing service";

const originalFlag = config.featureFlagPersonalDataPrevention;
beforeEach(() => {
  config.featureFlagPersonalDataPrevention = true;
});
afterEach(() => {
  config.featureFlagPersonalDataPrevention = originalFlag;
});

describe("createProducerKeychain personal data prevention", () => {
  const createProducerKeychain = (members: string[] = []): Promise<unknown> =>
    authorizationService.createProducerKeychain(
      { producerKeychainSeed: { name, description, members } },
      getMockContext({ authData: getMockAuthData(generateId<TenantId>()) })
    );

  it("checks the name and the description before persisting", async () => {
    const before = await eventCount();

    await createProducerKeychain();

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
    detectionTransport.mockResolvedValueOnce({
      results: [
        { fieldId: "name", detectedCategories: [] },
        { fieldId: "description", detectedCategories: ["EMAIL_ADDRESS"] },
      ],
    });
    const before = await eventCount();

    await expect(createProducerKeychain()).rejects.toMatchObject({
      code: "personalDataRejected",
    });

    expect(await eventCount()).toBe(before);
  });

  it("does not check the texts when the members are duplicated", async () => {
    const member = generateId();

    await expect(
      createProducerKeychain([member, member])
    ).rejects.toMatchObject({ code: "duplicatedMembersInSeed" });

    expect(prevention.assertAllowed).not.toHaveBeenCalled();
  });
});

describe("updateProducerKeychain personal data prevention", () => {
  const addProducerKeychain = async (): Promise<ProducerKeychain> => {
    const producerKeychain: ProducerKeychain = {
      ...getMockProducerKeychain(),
      name: "Original name",
      description: "Original description",
    };
    await addOneProducerKeychain(producerKeychain);
    return producerKeychain;
  };

  const updateProducerKeychain = (
    producerKeychain: ProducerKeychain,
    seed: authorizationApi.ProducerKeychainUpdateSeed,
    producerId: TenantId = producerKeychain.producerId
  ): Promise<unknown> =>
    authorizationService.updateProducerKeychain(
      { producerKeychainId: producerKeychain.id, seed },
      getMockContext({ authData: getMockAuthData(producerId) })
    );

  it("checks the changed name and description before persisting", async () => {
    const producerKeychain = await addProducerKeychain();
    const before = await eventCount();

    await updateProducerKeychain(producerKeychain, { name, description });

    expect(prevention.assertAllowed).toHaveBeenCalledExactlyOnceWith(
      {
        fields: [
          { fieldId: "name", text: name },
          { fieldId: "description", text: description },
        ],
      },
      expect.anything()
    );
    expect(await eventCount()).toBe(before + 2);
  });

  it("checks only the text that changed", async () => {
    const producerKeychain = await addProducerKeychain();

    await updateProducerKeychain(producerKeychain, {
      name: producerKeychain.name,
      description,
    });

    expect(prevention.assertAllowed).toHaveBeenCalledExactlyOnceWith(
      { fields: [{ fieldId: "description", text: description }] },
      expect.anything()
    );
  });

  it("does not check unchanged texts", async () => {
    const producerKeychain = await addProducerKeychain();
    const before = await eventCount();

    await updateProducerKeychain(producerKeychain, {
      name: producerKeychain.name,
      description: producerKeychain.description,
    });

    expect(prevention.assertAllowed).not.toHaveBeenCalled();
    expect(await eventCount()).toBe(before + 2);
  });

  it("writes no events when personal data is detected", async () => {
    const producerKeychain = await addProducerKeychain();
    detectionTransport.mockResolvedValueOnce({
      results: [{ fieldId: "name", detectedCategories: ["EMAIL_ADDRESS"] }],
    });
    const before = await eventCount();

    await expect(
      updateProducerKeychain(producerKeychain, { name })
    ).rejects.toMatchObject({ code: "personalDataRejected" });

    expect(await eventCount()).toBe(before);
  });

  it("does not check the texts of a keychain of another tenant", async () => {
    const producerKeychain = await addProducerKeychain();

    await expect(
      updateProducerKeychain(
        producerKeychain,
        { name, description },
        generateId<TenantId>()
      )
    ).rejects.toMatchObject({ code: "tenantNotAllowedOnProducerKeychain" });

    expect(prevention.assertAllowed).not.toHaveBeenCalled();
  });
});
