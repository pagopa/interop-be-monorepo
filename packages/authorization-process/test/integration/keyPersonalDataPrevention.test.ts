import crypto from "crypto";
import {
  authorizationApi,
  selfcareV2ClientApi,
} from "pagopa-interop-api-clients";
import { calculateKid, createJWK } from "pagopa-interop-commons";
import {
  getMockAuthData,
  getMockClient,
  getMockContext,
  getMockKey,
  getMockProducerKeychain,
} from "pagopa-interop-commons-test";
import {
  Client,
  generateId,
  Key,
  ProducerKeychain,
  TenantId,
  UserId,
} from "pagopa-interop-models";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { config } from "../../src/config/config.js";
import {
  addOneClient,
  addOneProducerKeychain,
  authorizationService,
  detectionTransport,
  postgresDB,
  prevention,
  selfcareV2Client,
} from "../integrationUtils.js";

const eventCount = async (): Promise<number> => {
  const { count } = await postgresDB.one<{ count: string }>(
    'SELECT COUNT(*) AS count FROM "authorization".events'
  );
  return Number(count);
};

const publicKey = crypto.generateKeyPairSync("rsa", {
  modulusLength: 2048,
}).publicKey;
const base64Key = Buffer.from(
  publicKey.export({ type: "spki", format: "pem" })
).toString("base64url");

const name = "Billing signing key";
const keySeed: authorizationApi.KeySeed = {
  name,
  use: "ENC",
  key: base64Key,
  alg: "",
};
const existingKey: Key = {
  ...getMockKey(),
  kid: calculateKid(createJWK({ pemKeyBase64: keySeed.key })),
};

const ownerId = generateId<TenantId>();
const userId = generateId<UserId>();

const originalFlag = config.featureFlagPersonalDataPrevention;
beforeEach(() => {
  config.featureFlagPersonalDataPrevention = true;
  const securityUser: selfcareV2ClientApi.UserResource = {
    id: userId,
    name: "test",
    surname: "surname_test",
  };
  selfcareV2Client.getInstitutionUsersByProductUsingGET = vi.fn(async () => [
    securityUser,
  ]);
});
afterEach(() => {
  config.featureFlagPersonalDataPrevention = originalFlag;
});

describe("createKey personal data prevention", () => {
  const addClient = async (keys: Key[] = []): Promise<Client> => {
    const client = getMockClient({
      consumerId: ownerId,
      users: [userId],
      keys,
    });
    await addOneClient(client);
    return client;
  };

  const createKey = (
    client: Client,
    organizationId: TenantId = ownerId
  ): Promise<unknown> =>
    authorizationService.createKey(
      { clientId: client.id, keySeed },
      getMockContext({ authData: getMockAuthData(organizationId, userId) })
    );

  it("checks the key name before persisting", async () => {
    const client = await addClient();
    const before = await eventCount();

    await createKey(client);

    expect(prevention.assertAllowed).toHaveBeenCalledExactlyOnceWith(
      { fields: [{ fieldId: "name", text: name }] },
      expect.anything()
    );
    expect(await eventCount()).toBe(before + 1);
  });

  it("writes no events when personal data is detected", async () => {
    const client = await addClient();
    detectionTransport.mockResolvedValueOnce({
      results: [{ fieldId: "name", detectedCategories: ["EMAIL_ADDRESS"] }],
    });
    const before = await eventCount();

    await expect(createKey(client)).rejects.toMatchObject({
      code: "personalDataRejected",
    });

    expect(await eventCount()).toBe(before);
  });

  it("does not check the name when the key already exists", async () => {
    const client = await addClient([existingKey]);

    await expect(createKey(client)).rejects.toMatchObject({
      code: "keyAlreadyExists",
    });

    expect(prevention.assertAllowed).not.toHaveBeenCalled();
  });

  it("does not check the name for a client of another tenant", async () => {
    const client = await addClient();

    await expect(
      createKey(client, generateId<TenantId>())
    ).rejects.toMatchObject({ code: "tenantNotAllowedOnClient" });

    expect(prevention.assertAllowed).not.toHaveBeenCalled();
  });
});

describe("createProducerKeychainKey personal data prevention", () => {
  const addProducerKeychain = async (
    keys: Key[] = []
  ): Promise<ProducerKeychain> => {
    const producerKeychain: ProducerKeychain = {
      ...getMockProducerKeychain({ producerId: ownerId }),
      users: [userId],
      keys,
    };
    await addOneProducerKeychain(producerKeychain);
    return producerKeychain;
  };

  const createProducerKeychainKey = (
    producerKeychain: ProducerKeychain,
    organizationId: TenantId = ownerId
  ): Promise<unknown> =>
    authorizationService.createProducerKeychainKey(
      { producerKeychainId: producerKeychain.id, keySeed },
      getMockContext({ authData: getMockAuthData(organizationId, userId) })
    );

  it("checks the key name before persisting", async () => {
    const producerKeychain = await addProducerKeychain();
    const before = await eventCount();

    await createProducerKeychainKey(producerKeychain);

    expect(prevention.assertAllowed).toHaveBeenCalledExactlyOnceWith(
      { fields: [{ fieldId: "name", text: name }] },
      expect.anything()
    );
    expect(await eventCount()).toBe(before + 1);
  });

  it("writes no events when personal data is detected", async () => {
    const producerKeychain = await addProducerKeychain();
    detectionTransport.mockResolvedValueOnce({
      results: [{ fieldId: "name", detectedCategories: ["EMAIL_ADDRESS"] }],
    });
    const before = await eventCount();

    await expect(
      createProducerKeychainKey(producerKeychain)
    ).rejects.toMatchObject({ code: "personalDataRejected" });

    expect(await eventCount()).toBe(before);
  });

  it("does not check the name when the key already exists", async () => {
    const producerKeychain = await addProducerKeychain([existingKey]);

    await expect(
      createProducerKeychainKey(producerKeychain)
    ).rejects.toMatchObject({ code: "keyAlreadyExists" });

    expect(prevention.assertAllowed).not.toHaveBeenCalled();
  });

  it("does not check the name for a keychain of another tenant", async () => {
    const producerKeychain = await addProducerKeychain();

    await expect(
      createProducerKeychainKey(producerKeychain, generateId<TenantId>())
    ).rejects.toMatchObject({ code: "tenantNotAllowedOnProducerKeychain" });

    expect(prevention.assertAllowed).not.toHaveBeenCalled();
  });
});
