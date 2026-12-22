import "../middlewareMocks.js";
import { agreementApi } from "pagopa-interop-api-clients";
import { authRole } from "pagopa-interop-commons";
import { createUserPayload, signPayload } from "pagopa-interop-commons-test";
import { agreementState, generateId } from "pagopa-interop-models";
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
  addAgreementBetweenNewTenants,
  agreementService,
  detectionTransport,
  readLastAgreementEvent,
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

const api = await createApp(agreementService);

const sentinel = "private-text-sentinel";
const sentinelText = `Write to ${sentinel}`;
const sentinelFileName = `${sentinel}.pdf`;

describe.each([
  {
    route: "submit",
    state: agreementState.draft,
    requester: "consumer",
    fieldId: "consumerNotes",
    body: { consumerNotes: sentinelText },
  },
  {
    route: "update",
    state: agreementState.draft,
    requester: "consumer",
    fieldId: "consumerNotes",
    body: { consumerNotes: sentinelText },
  },
  {
    route: "reject",
    state: agreementState.pending,
    requester: "producer",
    fieldId: "reason",
    body: { reason: sentinelText },
  },
  {
    route: "consumer-documents",
    state: agreementState.draft,
    requester: "consumer",
    fieldId: "name",
    body: {
      id: generateId(),
      name: sentinelFileName,
      prettyName: sentinelText,
      contentType: "application/pdf",
      path: `consumer-documents/${sentinelFileName}`,
    },
  },
] as const)("$route via HTTP", ({ route, state, requester, fieldId, body }) => {
  const originalFlag = config.featureFlagPersonalDataPrevention;
  beforeEach(() => {
    config.featureFlagPersonalDataPrevention = true;
  });
  afterEach(() => {
    config.featureFlagPersonalDataPrevention = originalFlag;
    logs.forEach((log) => log.mockClear());
  });

  it(`keeps ${fieldId} with personal data out of the response and the logs`, async () => {
    const parties = await addAgreementBetweenNewTenants(state);
    detectionTransport.mockResolvedValueOnce({
      results: [{ fieldId, detectedCategories: ["EMAIL_ADDRESS"] }],
    });
    logs.forEach((log) => log.mockClear());

    const res = await request(api)
      .post(`/agreements/${parties.agreement.id}/${route}`)
      .set(
        "Authorization",
        `Bearer ${signPayload({ ...createUserPayload(authRole.ADMIN_ROLE), organizationId: parties[requester].id })}`
      )
      .set("X-Correlation-Id", generateId())
      .send(body);

    expect(res.status).toBe(400);
    // BFF and M2M read fieldId and detectedCategories from these errors.
    expect(agreementApi.Problem.parse(res.body).errors).toEqual([
      {
        code: "002-0032",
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
    expect(await readLastAgreementEvent(parties.agreement.id)).toMatchObject({
      version: "0",
    });
  });
});
