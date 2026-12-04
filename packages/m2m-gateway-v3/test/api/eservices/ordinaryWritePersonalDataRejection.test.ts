import { AxiosError, AxiosHeaders } from "axios";
import { m2mGatewayApiV3 } from "pagopa-interop-api-clients";
import { authRole } from "pagopa-interop-commons";
import {
  generateToken,
  getMockDPoPProof,
  getMockedApiEservice,
} from "pagopa-interop-commons-test";
import request from "supertest";
import { describe, expect, it, vi } from "vitest";

import { appBasePath } from "../../../src/config/appBasePath.js";
import { api, mockEserviceService } from "../../vitest.api.setup.js";

const eservice = getMockedApiEservice();
const createSeed: m2mGatewayApiV3.EServiceSeed = {
  name: eservice.name,
  description: eservice.description,
  technology: eservice.technology,
  mode: eservice.mode,
  descriptor: {
    audience: ["audience"],
    voucherLifespan: 1000,
    dailyCallsPerConsumer: 100,
    dailyCallsTotal: 100,
    agreementApprovalPolicy: "AUTOMATIC",
  },
};

const routes = [
  {
    operation: "createEService",
    path: "/eservices",
    fields: ["name", "description"],
  },
  {
    operation: "updatePublishedEServiceName",
    path: `/eservices/${eservice.id}/name`,
    fields: ["name"],
  },
] as const;

// Real router/auth/parser with a mocked service, not a Catalog transport test.
describe.each(routes)("$operation personal data rejection", (route) => {
  const makeRequest = async () => {
    const token = generateToken(authRole.M2M_ADMIN_ROLE);
    const req =
      route.operation === "createEService"
        ? request(api).post(`${appBasePath}${route.path}`)
        : request(api).patch(`${appBasePath}${route.path}`);
    return req
      .set("Authorization", `DPoP ${token}`)
      .set("DPoP", (await getMockDPoPProof()).dpopProofJWS)
      .set(
        "Content-Type",
        route.operation === "createEService"
          ? "application/json"
          : "application/merge-patch+json"
      )
      .send(
        route.operation === "createEService"
          ? createSeed
          : { name: "updated name" }
      );
  };

  const rejection = (fieldId: string) => ({
    code: "001-0079",
    detail: "Technical Catalog detail",
    fieldId,
    detectedCategories: ["IT_FISCAL_CODE", "EMAIL_ADDRESS"],
    raw: "RAW_PII_SENTINEL",
  });

  const mockRejection = (errors: unknown[], httpStatus = 400, status = 400) => {
    const problem = {
      type: "about:blank",
      status,
      title: "Personal data rejected",
      detail: "Technical Catalog detail",
      correlationId: "catalog-ordinary-write-correlation",
      raw: "RAW_PII_SENTINEL",
      errors,
    };
    const config = { headers: new AxiosHeaders() };
    const error = new AxiosError(
      "Catalog request failed",
      undefined,
      config,
      undefined,
      {
        data: problem,
        status: httpStatus,
        statusText: "Failure",
        headers: {},
        config,
      }
    );
    mockEserviceService[route.operation] = vi.fn().mockRejectedValue(error);
    return { problem, error };
  };

  it.each(["name", "description", "both"])(
    "enriches only allowed fields: %s",
    async (selection) => {
      const fields = selection === "both" ? ["name", "description"] : [selection];
      const { problem, error } = mockRejection(
        fields.flatMap((fieldId) => [
          rejection(fieldId),
          { ...rejection(fieldId), detectedCategories: ["EMAIL_ADDRESS"] },
        ])
      );
      const original = structuredClone(problem);
      const res = await makeRequest();
      const allowed = fields.every((field) =>
        route.fields.some((allowedField) => allowedField === field)
      );

      expect(res.status).toBe(400);
      expect(res.body).toEqual({
        type: problem.type,
        status: 400,
        title: problem.title,
        detail: problem.detail,
        correlationId: problem.correlationId,
        errors: allowed
          ? fields.map((fieldId) => ({
              code: "001-0079",
              detail: `The field "${fieldId}" contains personal data: EMAIL_ADDRESS, IT_FISCAL_CODE. Remove this information and retry.`,
              fieldId,
              detectedCategories: ["EMAIL_ADDRESS", "IT_FISCAL_CODE"],
            }))
          : problem.errors.map(() => ({
              code: "001-0079",
              detail: problem.detail,
            })),
      });
      expect(m2mGatewayApiV3.Problem.safeParse(res.body).success).toBe(true);
      expect(JSON.stringify(res.body)).not.toContain("RAW_PII_SENTINEL");
      for (const item of res.body.errors) {
        expect(Object.keys(item).sort()).toEqual(
          allowed
            ? ["code", "detail", "detectedCategories", "fieldId"]
            : ["code", "detail"]
        );
      }
      expect(problem).toEqual(original);
      expect(error.response?.data).toBe(problem);
      expect(mockEserviceService[route.operation]).toHaveBeenCalledTimes(1);
    }
  );

  it.each([
    { label: "legacy", metadata: {} },
    { label: "missing categories", metadata: { fieldId: "name" } },
    {
      label: "malformed categories",
      metadata: { fieldId: "name", detectedCategories: ["FUTURE_CATEGORY"] },
    },
    {
      label: "unmapped field",
      metadata: { fieldId: "unknown", detectedCategories: ["EMAIL_ADDRESS"] },
    },
    {
      label: "HTTP409/body400",
      metadata: { fieldId: "name", detectedCategories: ["EMAIL_ADDRESS"] },
      httpStatus: 409,
    },
    {
      label: "HTTP400/body409",
      metadata: { fieldId: "name", detectedCategories: ["EMAIL_ADDRESS"] },
      bodyStatus: 409,
    },
  ])(
    "preserves ordinary code/detail/status/correlation for $label",
    async (testCase) => {
      const { problem } = mockRejection(
        [
          {
            code: "001-0079",
            detail: "Technical Catalog detail",
            ...testCase.metadata,
            raw: "RAW_PII_SENTINEL",
          },
        ],
        testCase.httpStatus ?? 400,
        testCase.bodyStatus ?? 400
      );
      const original = structuredClone(problem);
      const res = await makeRequest();

      expect(res.status).toBe(problem.status);
      expect(res.body).toEqual({
        type: problem.type,
        status: problem.status,
        title: problem.title,
        detail: problem.detail,
        correlationId: problem.correlationId,
        errors: [{ code: "001-0079", detail: problem.detail }],
      });
      expect(problem).toEqual(original);
    }
  );

  it("preserves mixed error codes without enrichment or extra properties", async () => {
    const { problem } = mockRejection([
      rejection("name"),
      { code: "001-0001", detail: "Other domain error", raw: "RAW_PII_SENTINEL" },
    ]);
    const original = structuredClone(problem);
    const res = await makeRequest();

    expect(res.status).toBe(400);
    expect(res.body).toEqual({
      type: problem.type,
      status: 400,
      title: problem.title,
      detail: problem.detail,
      correlationId: problem.correlationId,
      errors: [
        { code: "001-0079", detail: problem.detail },
        { code: "001-0001", detail: "Other domain error" },
      ],
    });
    expect(problem).toEqual(original);
  });
});
