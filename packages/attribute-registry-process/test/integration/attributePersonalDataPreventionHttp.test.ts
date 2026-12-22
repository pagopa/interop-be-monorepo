import "../middlewareMocks.js";
import { randomUUID } from "crypto";
import { attributeRegistryApi } from "pagopa-interop-api-clients";
import { authRole } from "pagopa-interop-commons";
import {
  createUserPayload,
  getMockTenant,
  signPayload,
} from "pagopa-interop-commons-test";
import { Tenant, generateId } from "pagopa-interop-models";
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
  addOneTenant,
  attributeRegistryService,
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

const api = await createApp(attributeRegistryService);

const eventCount = async (): Promise<number> => {
  const { count } = await postgresDB.one<{ count: string }>(
    "SELECT COUNT(*) AS count FROM attribute.events"
  );
  return Number(count);
};

const sentinel = "private-text-sentinel";

describe.each([
  { route: "/declaredAttributes", code: undefined },
  { route: "/verifiedAttributes", code: undefined },
  { route: "/certifiedAttributes", code: "registered-provider" },
  { route: "/certifiedDiscreteAttributes", code: "registered-provider" },
] as const)("POST $route through HTTP", ({ route, code }) => {
  const originalFlag = config.featureFlagPersonalDataPrevention;
  beforeEach(() => {
    config.featureFlagPersonalDataPrevention = true;
  });
  afterEach(() => {
    config.featureFlagPersonalDataPrevention = originalFlag;
    logs.forEach((log) => log.mockClear());
  });

  it("keeps the attribute texts out of the response and the logs", async () => {
    const tenant: Tenant = {
      ...getMockTenant(),
      features: [{ type: "PersistentCertifier", certifierId: randomUUID() }],
    };
    await addOneTenant(tenant);
    detectionTransport.mockResolvedValueOnce({
      results: [
        { fieldId: "name", detectedCategories: [] },
        { fieldId: "description", detectedCategories: ["EMAIL_ADDRESS"] },
      ],
    });
    const before = await eventCount();
    logs.forEach((log) => log.mockClear());

    const res = await request(api)
      .post(route)
      .set(
        "Authorization",
        `Bearer ${signPayload({ ...createUserPayload(authRole.ADMIN_ROLE), organizationId: tenant.id })}`
      )
      .set("X-Correlation-Id", generateId())
      .send({
        name: `Attribute of ${sentinel}`,
        description: `Write to ${sentinel}`,
        ...(code && { code }),
      });

    expect(res.status).toBe(400);
    // BFF and M2M read fieldId and detectedCategories from these errors.
    expect(attributeRegistryApi.Problem.parse(res.body).errors).toEqual([
      {
        code: "003-0006",
        detail: "The submitted text contains personal data",
        fieldId: "description",
        detectedCategories: ["EMAIL_ADDRESS"],
      },
    ]);
    expect(JSON.stringify(res.body)).not.toContain(sentinel);
    // The rejection is logged, without the checked texts.
    const diagnostics = JSON.stringify(logs.flatMap((log) => log.mock.calls));
    expect(diagnostics).toContain("The submitted text contains personal data");
    expect(diagnostics).not.toContain(sentinel);
    expect(await eventCount()).toBe(before);
  });
});
