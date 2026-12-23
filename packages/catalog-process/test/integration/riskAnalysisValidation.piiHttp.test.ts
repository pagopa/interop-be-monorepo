import "../middlewareMocks.js";
import { catalogApi } from "pagopa-interop-api-clients";
import { authRole } from "pagopa-interop-commons";
import {
  createUserPayload,
  getMockDescriptor,
  getMockEService,
  getMockTenant,
  getMockValidRiskAnalysis,
  signPayload,
} from "pagopa-interop-commons-test";
import {
  descriptorState,
  EService,
  eserviceMode,
  generateId,
  RiskAnalysis,
  tenantKind,
} from "pagopa-interop-models";
import request from "supertest";
import { afterAll, describe, expect, it, vi } from "vitest";

import { createApp } from "../../src/app.js";
import {
  addOneEService,
  addOneTenant,
  catalogService,
  countEserviceEvents,
} from "../integrationUtils.js";
import { buildRiskAnalysisSeed } from "../mockUtils.js";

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

const api = await createApp(catalogService);

const sentinel = "risk-analysis-private-sentinel";

const withUnknownAnswer = (
  seed: catalogApi.EServiceRiskAnalysisSeed
): catalogApi.EServiceRiskAnalysisSeed => ({
  ...seed,
  riskAnalysisForm: {
    ...seed.riskAnalysisForm,
    answers: { ...seed.riskAnalysisForm.answers, [sentinel]: ["value"] },
  },
});

const withUnknownVersion = (
  seed: catalogApi.EServiceRiskAnalysisSeed
): catalogApi.EServiceRiskAnalysisSeed => ({
  ...seed,
  riskAnalysisForm: { ...seed.riskAnalysisForm, version: sentinel },
});

const addReceiveEservice = async (
  riskAnalysis: RiskAnalysis
): Promise<EService> => {
  const producer = { ...getMockTenant(), kind: tenantKind.PA };
  const eservice: EService = {
    ...getMockEService(),
    producerId: producer.id,
    mode: eserviceMode.receive,
    descriptors: [{ ...getMockDescriptor(), state: descriptorState.draft }],
    riskAnalysis: [riskAnalysis],
  };
  await addOneTenant(producer);
  await addOneEService(eservice);
  return eservice;
};

type Target = { eservice: EService; riskAnalysis: RiskAnalysis };

describe.each([
  {
    operation: "create",
    path: ({ eservice }: Target): string =>
      `/eservices/${eservice.id}/riskAnalysis`,
  },
  {
    operation: "update",
    path: ({ eservice, riskAnalysis }: Target): string =>
      `/eservices/${eservice.id}/riskAnalysis/${riskAnalysis.id}`,
  },
])("Risk analysis $operation through real Catalog HTTP", ({ path }) => {
  it.each([
    {
      invalidForm: "an unknown answer",
      build: withUnknownAnswer,
      detail: "Unexpected field in the form",
    },
    {
      invalidForm: "an unknown rules version",
      build: withUnknownVersion,
      detail: "Ruleset version not found for tenant kind PA",
    },
  ])(
    "keeps $invalidForm out of the 400 response and the logs",
    async ({ build, detail }) => {
      const riskAnalysis = getMockValidRiskAnalysis(tenantKind.PA);
      const eservice = await addReceiveEservice(riskAnalysis);
      const seed = build({
        ...buildRiskAnalysisSeed(riskAnalysis),
        name: "Billing risk analysis",
      });
      logs.forEach((log) => log.mockClear());

      const res = await request(api)
        .post(path({ eservice, riskAnalysis }))
        .set(
          "Authorization",
          `Bearer ${signPayload({ ...createUserPayload(authRole.ADMIN_ROLE), organizationId: eservice.producerId })}`
        )
        .set("X-Correlation-Id", generateId())
        .send(seed);

      expect(res.status).toBe(400);
      const problem = catalogApi.Problem.parse(res.body);
      expect(problem.errors).toEqual([
        { code: "001-0016", detail: expect.stringContaining(detail) },
      ]);
      expect(JSON.stringify(res.body)).not.toContain(sentinel);
      const diagnostics = JSON.stringify(logs.flatMap((log) => log.mock.calls));
      expect(diagnostics).not.toContain(sentinel);
      expect(await countEserviceEvents(eservice.id)).toBe(1);
    }
  );
});
