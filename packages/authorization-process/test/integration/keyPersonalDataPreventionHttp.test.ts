import "../mockHttpMiddleware.js";
import crypto from "crypto";
import {
  authorizationApi,
  selfcareV2ClientApi,
} from "pagopa-interop-api-clients";
import { authRole } from "pagopa-interop-commons";
import {
  createUserPayload,
  getMockClient,
  getMockProducerKeychain,
  signPayload,
} from "pagopa-interop-commons-test";
import {
  generateId,
  TenantId,
  unsafeBrandId,
  UserId,
} from "pagopa-interop-models";
import request from "supertest";
import {
  afterAll,
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";

import { createApp } from "../../src/app.js";
import { config } from "../../src/config/config.js";
import {
  addOneClient,
  addOneProducerKeychain,
  authorizationService,
  detectionTransport,
  postgresDB,
  selfcareV2Client,
} from "../integrationUtils.js";

// Exercise the real logger rather than its NODE_ENV=test silent mode.
const { previousNodeEnv, logs } = vi.hoisted(() => {
  const previous = process.env.NODE_ENV;
  process.env.NODE_ENV = "development";
  return {
    previousNodeEnv: previous,
    logs: [
      vi.spyOn(console, "log"),
      vi.spyOn(console, "warn"),
      vi.spyOn(console, "error"),
    ],
  };
});
afterAll(() => {
  logs.forEach((log) => log.mockRestore());
  if (previousNodeEnv === undefined) delete process.env.NODE_ENV;
  else process.env.NODE_ENV = previousNodeEnv;
});

const api = await createApp(authorizationService);

const publicKey = crypto.generateKeyPairSync("rsa", {
  modulusLength: 2048,
}).publicKey;
const base64Key = Buffer.from(
  publicKey.export({ type: "spki", format: "pem" })
).toString("base64url");

const sentinel = "key-private-sentinel";
const keySeed: authorizationApi.KeySeed = {
  name: `Key for ${sentinel}`,
  use: "ENC",
  key: base64Key,
  alg: "",
};

const eventCount = async (): Promise<number> => {
  const { count } = await postgresDB.one<{ count: string }>(
    'SELECT COUNT(*) AS count FROM "authorization".events'
  );
  return Number(count);
};

const rejectName = (): void => {
  detectionTransport.mockResolvedValueOnce({
    results: [{ fieldId: "name", detectedCategories: ["EMAIL_ADDRESS"] }],
  });
  logs.forEach((log) => log.mockClear());
};

const expectRejectedWithoutText = (res: request.Response): void => {
  expect(res.status).toBe(400);
  // BFF and M2M read fieldId and detectedCategories from these errors.
  expect(authorizationApi.Problem.parse(res.body).errors).toEqual([
    {
      code: "006-0041",
      detail: "The submitted text contains personal data",
      fieldId: "name",
      detectedCategories: ["EMAIL_ADDRESS"],
    },
  ]);
  expect(JSON.stringify(res.body)).not.toContain(sentinel);
  // The rejection is logged, without the checked text.
  const diagnostics = JSON.stringify(logs.flatMap((log) => log.mock.calls));
  expect(diagnostics).toContain("The submitted text contains personal data");
  expect(diagnostics).not.toContain(sentinel);
};

describe("key names with personal data through HTTP", () => {
  const payload = createUserPayload(authRole.ADMIN_ROLE);
  const ownerId = unsafeBrandId<TenantId>(payload.organizationId);
  const userId = unsafeBrandId<UserId>(payload.uid);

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
    logs.forEach((log) => log.mockClear());
  });

  it("POST /clients/:clientId/keys keeps them out of the response and the logs", async () => {
    const client = getMockClient({ consumerId: ownerId, users: [userId] });
    await addOneClient(client);
    rejectName();
    const before = await eventCount();

    const res = await request(api)
      .post(`/clients/${client.id}/keys`)
      .set("Authorization", `Bearer ${signPayload(payload)}`)
      .set("X-Correlation-Id", generateId())
      .send(keySeed);

    expectRejectedWithoutText(res);
    expect(await eventCount()).toBe(before);
  });

  it("POST /producerKeychains/:producerKeychainId/keys keeps them out of the response and the logs", async () => {
    const producerKeychain = {
      ...getMockProducerKeychain({ producerId: ownerId }),
      users: [userId],
    };
    await addOneProducerKeychain(producerKeychain);
    rejectName();
    const before = await eventCount();

    const res = await request(api)
      .post(`/producerKeychains/${producerKeychain.id}/keys`)
      .set("Authorization", `Bearer ${signPayload(payload)}`)
      .set("X-Correlation-Id", generateId())
      .send(keySeed);

    expectRejectedWithoutText(res);
    expect(await eventCount()).toBe(before);
  });
});
