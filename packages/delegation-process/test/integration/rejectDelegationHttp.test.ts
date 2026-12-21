import "../middlewareMocks.js";
import { delegationApi } from "pagopa-interop-api-clients";
import { authRole } from "pagopa-interop-commons";
import {
  createUserPayload,
  getMockDelegation,
  getMockTenant,
  signPayload,
} from "pagopa-interop-commons-test";
import {
  delegationKind,
  delegationState,
  generateId,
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
  addOneDelegation,
  delegationService,
  detectionTransport,
  readLastDelegationEvent,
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

const api = await createApp(delegationService);

const sentinel = "private-reason-sentinel";

describe.each([
  { kind: delegationKind.delegatedConsumer, path: "consumer" },
  { kind: delegationKind.delegatedProducer, path: "producer" },
])("reject $path delegation through HTTP", ({ kind, path }) => {
  const originalFlag = config.featureFlagPersonalDataPrevention;
  beforeEach(() => {
    config.featureFlagPersonalDataPrevention = true;
  });
  afterEach(() => {
    config.featureFlagPersonalDataPrevention = originalFlag;
    logs.forEach((log) => log.mockClear());
  });

  it("keeps a rejection reason with personal data out of the response and the logs", async () => {
    const delegate = getMockTenant();
    const delegation = getMockDelegation({
      kind,
      state: delegationState.waitingForApproval,
      delegateId: delegate.id,
    });
    await addOneDelegation(delegation);
    detectionTransport.mockResolvedValueOnce({
      results: [
        { fieldId: "rejectionReason", detectedCategories: ["EMAIL_ADDRESS"] },
      ],
    });
    logs.forEach((log) => log.mockClear());

    const res = await request(api)
      .post(`/${path}/delegations/${delegation.id}/reject`)
      .set(
        "Authorization",
        `Bearer ${signPayload({ ...createUserPayload(authRole.ADMIN_ROLE), organizationId: delegate.id })}`
      )
      .set("X-Correlation-Id", generateId())
      .send({ rejectionReason: `Write to ${sentinel}` });

    expect(res.status).toBe(400);
    expect(delegationApi.Problem.parse(res.body).errors).toEqual([
      expect.objectContaining({
        code: "010-0017",
        detail: "The submitted text contains personal data",
      }),
    ]);
    expect(JSON.stringify(res.body)).not.toContain(sentinel);
    // The rejection is logged, without the rejection reason.
    const diagnostics = JSON.stringify(logs.flatMap((log) => log.mock.calls));
    expect(diagnostics).toContain("The submitted text contains personal data");
    expect(diagnostics).not.toContain(sentinel);
    expect(await readLastDelegationEvent(delegation.id)).toMatchObject({
      version: "0",
    });
  });
});
