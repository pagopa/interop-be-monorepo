import { authorizationApi } from "pagopa-interop-api-clients";
import {
  getMockAuthData,
  getMockClient,
  getMockContext,
} from "pagopa-interop-commons-test";
import {
  Client,
  ClientKind,
  clientKind,
  generateId,
  TenantId,
} from "pagopa-interop-models";
import { match } from "ts-pattern";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { config } from "../../src/config/config.js";
import {
  addOneClient,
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

const name = "Billing integration";
const description = "Client used by the billing service";

const originalFlag = config.featureFlagPersonalDataPrevention;
beforeEach(() => {
  config.featureFlagPersonalDataPrevention = true;
});
afterEach(() => {
  config.featureFlagPersonalDataPrevention = originalFlag;
});

const createClient = (
  kind: ClientKind,
  members: string[] = []
): Promise<unknown> => {
  const clientSeed: authorizationApi.ClientSeed = {
    name,
    description,
    members,
  };
  const ctx = getMockContext({
    authData: getMockAuthData(generateId<TenantId>()),
  });
  return match(kind)
    .with(clientKind.consumer, () =>
      authorizationService.createConsumerClient({ clientSeed }, ctx)
    )
    .with(clientKind.api, () =>
      authorizationService.createApiClient({ clientSeed }, ctx)
    )
    .exhaustive();
};

describe.each(Object.values(clientKind))(
  "create %s client personal data prevention",
  (kind) => {
    it("checks the name and the description before persisting", async () => {
      const before = await eventCount();

      await createClient(kind);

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

      await expect(createClient(kind)).rejects.toMatchObject({
        code: "personalDataRejected",
      });

      expect(await eventCount()).toBe(before);
    });

    it("does not check the texts when the members are duplicated", async () => {
      const member = generateId();

      await expect(createClient(kind, [member, member])).rejects.toMatchObject({
        code: "duplicatedMembersInSeed",
      });

      expect(prevention.assertAllowed).not.toHaveBeenCalled();
    });
  }
);

describe("updateClient personal data prevention", () => {
  const addClient = async (): Promise<Client> => {
    const client: Client = {
      ...getMockClient({ kind: clientKind.consumer }),
      name: "Original name",
      description: "Original description",
    };
    await addOneClient(client);
    return client;
  };

  const updateClient = (
    client: Client,
    seed: authorizationApi.ClientUpdateSeed,
    consumerId: TenantId = client.consumerId
  ): Promise<unknown> =>
    authorizationService.updateClient(
      { clientId: client.id, seed },
      getMockContext({ authData: getMockAuthData(consumerId) })
    );

  it("checks the changed name and description before persisting", async () => {
    const client = await addClient();
    const before = await eventCount();

    await updateClient(client, { name, description });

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
    const client = await addClient();

    await updateClient(client, { name: client.name, description });

    expect(prevention.assertAllowed).toHaveBeenCalledExactlyOnceWith(
      { fields: [{ fieldId: "description", text: description }] },
      expect.anything()
    );
  });

  it("does not check unchanged texts", async () => {
    const client = await addClient();
    const before = await eventCount();

    await updateClient(client, {
      name: client.name,
      description: client.description,
    });

    expect(prevention.assertAllowed).not.toHaveBeenCalled();
    expect(await eventCount()).toBe(before + 2);
  });

  it("writes no events when personal data is detected", async () => {
    const client = await addClient();
    detectionTransport.mockResolvedValueOnce({
      results: [{ fieldId: "name", detectedCategories: ["EMAIL_ADDRESS"] }],
    });
    const before = await eventCount();

    await expect(updateClient(client, { name })).rejects.toMatchObject({
      code: "personalDataRejected",
    });

    expect(await eventCount()).toBe(before);
  });

  it("does not check the texts of a client of another tenant", async () => {
    const client = await addClient();

    await expect(
      updateClient(client, { name, description }, generateId<TenantId>())
    ).rejects.toMatchObject({ code: "tenantNotAllowedOnClient" });

    expect(prevention.assertAllowed).not.toHaveBeenCalled();
  });
});
