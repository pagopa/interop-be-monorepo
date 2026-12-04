import { AxiosError, AxiosHeaders, InternalAxiosRequestConfig } from "axios";
import { catalogApi, m2mGatewayApiV3 } from "pagopa-interop-api-clients";
import { AuthRole, authRole } from "pagopa-interop-commons";
import {
  generateToken,
  getMockedApiEservice,
  getMockDPoPProof,
} from "pagopa-interop-commons-test";
import { pollingMaxRetriesExceeded } from "pagopa-interop-models";
import request from "supertest";
import { describe, it, expect, vi } from "vitest";

import { toM2MGatewayApiEService } from "../../../src/api/eserviceApiConverter.js";
import { appBasePath } from "../../../src/config/appBasePath.js";
import { config } from "../../../src/config/config.js";
import { missingMetadata } from "../../../src/model/errors.js";
import { api, mockEserviceService } from "../../vitest.api.setup.js";

describe("PATCH /eservices/:eserviceId router test", () => {
  const mockEService: catalogApi.EService = getMockedApiEservice();

  const mockUpdateSeed: m2mGatewayApiV3.EServiceDraftUpdateSeed = {
    name: "updated name",
    description: "updated description",
    technology: "REST",
    isSignalHubEnabled: true,
    isConsumerDelegable: false,
    isClientAccessDelegable: true,
    mode: "RECEIVE",
  };

  const mockM2MEService: m2mGatewayApiV3.EService =
    toM2MGatewayApiEService(mockEService);

  const makeRequest = async (
    token: string,
    eserviceId: string = mockEService.id,
    body: m2mGatewayApiV3.EServiceDraftUpdateSeed = mockUpdateSeed
  ) =>
    request(api)
      .patch(`${appBasePath}/eservices/${eserviceId}`)
      .set("Authorization", `DPoP ${token}`)
      .set("DPoP", (await getMockDPoPProof()).dpopProofJWS)
      .set("Content-Type", "application/merge-patch+json")
      .send(body);

  it.each([
    { fields: ["name"] },
    { fields: ["description"] },
    { fields: ["name", "description"] },
  ])(
    "projects PATCH personal data rejection for $fields",
    async ({ fields }) => {
      const detail = "Technical Catalog detail";
      const problem = {
        type: "about:blank",
        status: 400,
        title: "Personal data rejected",
        detail,
        correlationId: "catalog-patch-correlation",
        raw: "RAW_PII_SENTINEL",
        errors: fields.flatMap((fieldId) => [
          {
            code: "001-0079",
            detail,
            fieldId,
            detectedCategories: ["IT_FISCAL_CODE", "EMAIL_ADDRESS"],
            raw: "RAW_PII_SENTINEL",
          },
          {
            code: "001-0079",
            detail,
            fieldId,
            detectedCategories: ["EMAIL_ADDRESS"],
          },
        ]),
      };
      const original = structuredClone(problem);
      const config = { headers: new AxiosHeaders() };
      const error = new AxiosError(
        "Catalog request failed",
        undefined,
        config,
        undefined,
        { data: problem, status: 400, statusText: "Failure", headers: {}, config }
      );
      mockEserviceService.updateDraftEService = vi.fn().mockRejectedValue(error);

      const res = await makeRequest(generateToken(authRole.M2M_ADMIN_ROLE));

      expect(res.status).toBe(400);
      expect(res.body).toEqual({
        type: problem.type,
        status: 400,
        title: problem.title,
        detail,
        correlationId: "catalog-patch-correlation",
        errors: fields.map((fieldId) => ({
          code: "001-0079",
          detail: `The field "${fieldId}" contains personal data: EMAIL_ADDRESS, IT_FISCAL_CODE. Remove this information and retry.`,
          fieldId,
          detectedCategories: ["EMAIL_ADDRESS", "IT_FISCAL_CODE"],
        })),
      });
      expect(m2mGatewayApiV3.Problem.safeParse(res.body).success).toBe(true);
      for (const item of res.body.errors) {
        expect(Object.keys(item).sort()).toEqual([
          "code",
          "detail",
          "detectedCategories",
          "fieldId",
        ]);
      }
      expect(JSON.stringify(res.body)).not.toContain("RAW_PII_SENTINEL");
      expect(problem).toEqual(original);
      expect(error.response?.data).toBe(problem);
    }
  );

  it.each([
    { label: "legacy", metadata: {} },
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
      httpStatus: 409,
      metadata: { fieldId: "name", detectedCategories: ["EMAIL_ADDRESS"] },
    },
    {
      label: "HTTP400/body409",
      bodyStatus: 409,
      metadata: { fieldId: "description", detectedCategories: ["EMAIL_ADDRESS"] },
    },
  ])("preserves ordinary PATCH mapping for $label", async (testCase) => {
    const detail = "Technical Catalog detail";
    const status = testCase.bodyStatus ?? 400;
    const problem = {
      type: "about:blank",
      status,
      title: "Personal data rejected",
      detail,
      correlationId: "catalog-patch-correlation",
      errors: [
        { code: "001-0079", detail, ...testCase.metadata, raw: "RAW_PII_SENTINEL" },
      ],
    };
    const original = structuredClone(problem);
    const config = { headers: new AxiosHeaders() };
    mockEserviceService.updateDraftEService = vi.fn().mockRejectedValue(
      new AxiosError("Catalog request failed", undefined, config, undefined, {
        data: problem,
        status: testCase.httpStatus ?? 400,
        statusText: "Failure",
        headers: {},
        config,
      })
    );

    const res = await makeRequest(generateToken(authRole.M2M_ADMIN_ROLE));

    expect(res.status).toBe(status);
    expect(res.body).toEqual({
      type: problem.type,
      status,
      title: problem.title,
      detail,
      correlationId: "catalog-patch-correlation",
      errors: [{ code: "001-0079", detail }],
    });
    expect(m2mGatewayApiV3.Problem.safeParse(res.body).success).toBe(true);
    expect(problem).toEqual(original);
  });

  const authorizedRoles: AuthRole[] = [authRole.M2M_ADMIN_ROLE];
  it.each(authorizedRoles)(
    "Should return 200 and perform service calls for user with role %s",
    async (role) => {
      mockEserviceService.updateDraftEService = vi
        .fn()
        .mockResolvedValue(mockM2MEService);

      const token = generateToken(role);
      const res = await makeRequest(token);

      expect(res.status).toBe(200);
      expect(res.body).toEqual(mockM2MEService);
      expect(mockEserviceService.updateDraftEService).toHaveBeenCalledWith(
        mockEService.id,
        mockUpdateSeed,
        expect.any(Object) // context
      );
    }
  );

  it.each(
    Object.values(authRole).filter((role) => !authorizedRoles.includes(role))
  )("Should return 403 for user with role %s", async (role) => {
    const token = generateToken(role);
    const res = await makeRequest(token);
    expect(res.status).toBe(403);
  });

  it.each([
    {},
    { name: "updated name" },
    { description: "updated description" },
    { name: "a".repeat(5), description: "a".repeat(10) },
    { name: "a".repeat(60), description: "a".repeat(400) },
    { personalData: null },
    { asyncExchange: null },
    { name: "updated name", description: "updated description" },
    {
      name: "updated name",
      description: "updated description",
      technology: "REST",
    },
    {
      name: "updated name",
      description: "updated description",
      technology: "REST",
      isSignalHubEnabled: true,
    },
    {
      name: "updated name",
      description: "updated description",
      technology: "REST",
      isSignalHubEnabled: true,
      isConsumerDelegable: false,
    },
    {
      name: "updated name",
      description: "updated description",
      technology: "REST",
      isSignalHubEnabled: true,
      isConsumerDelegable: false,
      isClientAccessDelegable: true,
      mode: "RECEIVE",
    },
    {
      name: "updated name",
      description: "updated description",
      technology: "REST",
      isSignalHubEnabled: true,
      isConsumerDelegable: false,
      isClientAccessDelegable: true,
      mode: "RECEIVE",
      personalData: true,
    },
  ] satisfies m2mGatewayApiV3.EServiceDraftUpdateSeed[])(
    "Should return 200 with partial seed and nullable fields (seed #%#)",
    async (seed) => {
      const token = generateToken(authRole.M2M_ADMIN_ROLE);
      const res = await makeRequest(token, mockEService.id, seed);
      expect(res.status).toBe(200);
    }
  );

  it("Should return 400 if passed an invalid eservice id", async () => {
    const token = generateToken(authRole.M2M_ADMIN_ROLE);
    const res = await makeRequest(token, "invalidEServiceId");
    expect(res.status).toBe(400);
  });

  it.each([
    { invalidParam: "invalidValue" },
    { name: "a".repeat(4) },
    { name: "a".repeat(61) },
    { name: null },
    { description: "a".repeat(401) },
    { description: null },
    { technology: "invalid" },
    { mode: "invalid" },
    { ...mockUpdateSeed, extraParam: -1 },
    { ...mockUpdateSeed, description: "short" },
  ])("Should return 400 if passed invalid seed", async (seed) => {
    const token = generateToken(authRole.M2M_ADMIN_ROLE);
    const res = await makeRequest(
      token,
      mockEService.id,
      seed as m2mGatewayApiV3.EServiceDraftUpdateSeed
    );

    expect(res.status).toBe(400);
  });

  it.each([400, 403, 404, 409])(
    "Should propagate catalog-process status %s",
    async (status) => {
      const problem = {
        type: "about:blank",
        title: "Catalog update failed",
        status,
        detail: "Catalog update failed",
        errors: [{ code: "004-0001", detail: "Catalog update failed" }],
      };
      mockEserviceService.updateDraftEService = vi.fn().mockRejectedValue(
        new AxiosError(
          "Catalog update failed",
          undefined,
          undefined,
          undefined,
          {
            status,
            data: problem,
            statusText: "Catalog update failed",
            config: {} as InternalAxiosRequestConfig,
            headers: {},
          }
        )
      );
      const res = await makeRequest(generateToken(authRole.M2M_ADMIN_ROLE));
      expect(res.status).toBe(status);
      expect(res.body.errors).toEqual(problem.errors);
    }
  );

  it.each([
    missingMetadata(),
    pollingMaxRetriesExceeded(
      config.defaultPollingMaxRetries,
      config.defaultPollingRetryDelay
    ),
  ])("Should return 500 in case of $code error", async (error) => {
    mockEserviceService.updateDraftEService = vi.fn().mockRejectedValue(error);
    const token = generateToken(authRole.M2M_ADMIN_ROLE);
    const res = await makeRequest(token);

    expect(res.status).toBe(500);
  });

  it.each([
    { ...mockM2MEService, createdAt: undefined },
    { ...mockM2MEService, id: "invalidId" },
    { ...mockM2MEService, extraParam: "extraValue" },
    {},
  ])(
    "Should return 500 when API model parsing fails for response",
    async (resp) => {
      mockEserviceService.updateDraftEService = vi.fn().mockResolvedValue(resp);
      const token = generateToken(authRole.M2M_ADMIN_ROLE);
      const res = await makeRequest(token);

      expect(res.status).toBe(500);
    }
  );
});
