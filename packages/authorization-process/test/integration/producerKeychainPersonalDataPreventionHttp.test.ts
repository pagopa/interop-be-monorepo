import "../mockHttpMiddleware.js";
import { authorizationApi } from "pagopa-interop-api-clients";
import { authRole } from "pagopa-interop-commons";
import {
  createUserPayload,
  getMockProducerKeychain,
  signPayload,
} from "pagopa-interop-commons-test";
import { generateId, TenantId, unsafeBrandId } from "pagopa-interop-models";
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
  addOneProducerKeychain,
  authorizationService,
  detectionTransport,
  postgresDB,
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

const sentinel = "keychain-private-sentinel";
const seed = {
  name: `Write to ${sentinel}`,
  description: `Keychain managed by ${sentinel}`,
};

const eventCount = async (): Promise<number> => {
  const { count } = await postgresDB.one<{ count: string }>(
    'SELECT COUNT(*) AS count FROM "authorization".events'
  );
  return Number(count);
};

const rejectField = (rejectedFieldId: string): void => {
  detectionTransport.mockImplementationOnce(async ({ fields }) => ({
    results: fields.map(({ fieldId }) => ({
      fieldId,
      detectedCategories: fieldId === rejectedFieldId ? ["EMAIL_ADDRESS"] : [],
    })),
  }));
  logs.forEach((log) => log.mockClear());
};

const expectRejectedWithoutText = (
  res: request.Response,
  fieldId: string
): void => {
  expect(res.status).toBe(400);
  // BFF and M2M read fieldId and detectedCategories from these errors.
  expect(authorizationApi.Problem.parse(res.body).errors).toEqual([
    {
      code: "006-0041",
      detail: "The submitted text contains personal data",
      fieldId,
      detectedCategories: ["EMAIL_ADDRESS"],
    },
  ]);
  expect(JSON.stringify(res.body)).not.toContain(sentinel);
  // The rejection is logged, without the checked text.
  const diagnostics = JSON.stringify(logs.flatMap((log) => log.mock.calls));
  expect(diagnostics).toContain("The submitted text contains personal data");
  expect(diagnostics).not.toContain(sentinel);
};

describe("producer keychain texts with personal data through HTTP", () => {
  const originalFlag = config.featureFlagPersonalDataPrevention;
  beforeEach(() => {
    config.featureFlagPersonalDataPrevention = true;
  });
  afterEach(() => {
    config.featureFlagPersonalDataPrevention = originalFlag;
    logs.forEach((log) => log.mockClear());
  });

  it("POST /producerKeychains keeps them out of the response and the logs", async () => {
    const payload = createUserPayload(authRole.ADMIN_ROLE);
    rejectField("description");

    const res = await request(api)
      .post("/producerKeychains")
      .set("Authorization", `Bearer ${signPayload(payload)}`)
      .set("X-Correlation-Id", generateId())
      .send({ ...seed, members: [] });

    expectRejectedWithoutText(res, "description");
    expect(await eventCount()).toBe(0);
  });

  it("PATCH /producerKeychains/:producerKeychainId keeps them out of the response and the logs", async () => {
    const payload = createUserPayload(authRole.ADMIN_ROLE);
    const producerKeychain = getMockProducerKeychain({
      producerId: unsafeBrandId<TenantId>(payload.organizationId),
    });
    await addOneProducerKeychain(producerKeychain);
    rejectField("name");
    const before = await eventCount();

    const res = await request(api)
      .patch(`/producerKeychains/${producerKeychain.id}`)
      .set("Authorization", `Bearer ${signPayload(payload)}`)
      .set("X-Correlation-Id", generateId())
      .send(seed);

    expectRejectedWithoutText(res, "name");
    expect(await eventCount()).toBe(before);
  });
});
