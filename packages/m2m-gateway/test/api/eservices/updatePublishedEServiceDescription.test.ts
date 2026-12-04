import { AxiosError, AxiosHeaders } from "axios";
import { createServer } from "node:http";
import { AddressInfo } from "node:net";
import {
  catalogApi,
  m2mGatewayApi,
  createZodiosClientEnhancedWithMetadata,
} from "pagopa-interop-api-clients";
import { AuthRole, authRole, FileManager } from "pagopa-interop-commons";
import {
  generateToken,
  getMockedApiEservice,
} from "pagopa-interop-commons-test";
import { pollingMaxRetriesExceeded } from "pagopa-interop-models";
import request from "supertest";
import { describe, it, expect, vi, afterAll } from "vitest";

import { toM2MGatewayApiEService } from "../../../src/api/eserviceApiConverter.js";
import { PagoPAInteropBeClients } from "../../../src/clients/clientsProvider.js";
import { appBasePath } from "../../../src/config/appBasePath.js";
import { config } from "../../../src/config/config.js";
import { missingMetadata } from "../../../src/model/errors.js";
import { eserviceServiceBuilder } from "../../../src/services/eserviceService.js";
import { api, mockEserviceService } from "../../vitest.api.setup.js";

// Exercise the real Winston sinks, which are silent under NODE_ENV=test.
const { logCapture, errorCapture } = await vi.hoisted(async () => {
  // The API setup caches a commons mock. Retain its auth boundary, but refresh
  // the real exports after reset so client interceptors and routes share the
  // enabled Winston instance instead of a stale NODE_ENV=test logger.
  const { authenticationMiddleware } = await import("pagopa-interop-commons");
  vi.stubEnv("NODE_ENV", "development");
  vi.resetModules();
  vi.doMock("pagopa-interop-commons", async () => ({
    ...(await vi.importActual<typeof import("pagopa-interop-commons")>(
      "pagopa-interop-commons"
    )),
    authenticationMiddleware,
  }));
  return {
    logCapture: vi.spyOn(console, "log").mockImplementation(() => undefined),
    errorCapture: vi
      .spyOn(console, "error")
      .mockImplementation(() => undefined),
  };
});
afterAll(() => {
  vi.unstubAllEnvs();
  logCapture.mockRestore();
  errorCapture.mockRestore();
});

describe("PATCH /eservices/:eserviceId/description router test", () => {
  const mockEService: catalogApi.EService = getMockedApiEservice();

  const mockSeed: m2mGatewayApi.EServiceDescriptionUpdateSeed = {
    description: "updated description",
  };

  const mockM2MEService: m2mGatewayApi.EService =
    toM2MGatewayApiEService(mockEService);

  it.each([400, 500])(
    "propagates Catalog prevention Problem %s",
    async (status) => {
      const detail =
        status === 400
          ? "The description contains personal data"
          : "Personal data prevention is unavailable";
      const problem = {
        type: "about:blank",
        status,
        title:
          status === 400
            ? "Personal data rejected"
            : "Personal data prevention unavailable",
        detail,
        correlationId: "catalog-correlation",
        errors: [{ code: "001-0079", detail }],
      };
      const config = { headers: new AxiosHeaders() };
      const error = new AxiosError(
        "Catalog request failed",
        undefined,
        config,
        undefined,
        { data: problem, status, statusText: "Failure", headers: {}, config }
      );
      mockEserviceService.updatePublishedEServiceDescription = vi
        .fn()
        .mockRejectedValue(error);
      const res = await makeRequest(generateToken(authRole.M2M_ADMIN_ROLE));
      expect(res.status).toBe(status);
      if (status === 400) {
        expect(res.body).toEqual(problem);
        expect(m2mGatewayApi.Problem.safeParse(res.body).success).toBe(true);
      } else {
        expect(res.body).toMatchObject({
          type: "about:blank",
          status: 500,
          title: "Unexpected error",
          detail: "Unexpected error",
          errors: [{ code: "012-9991", detail: "Unexpected error" }],
        });
        expect(JSON.stringify(res.body)).not.toContain("001-0079");
      }
    }
  );

  it("projects structured PII rejection without mutating the Catalog error", async () => {
    const detail = "Technical Catalog detail";
    const problem = {
      type: "about:blank",
      status: 400,
      title: "Technical Catalog title",
      detail,
      correlationId: "catalog-correlation",
      raw: "RAW_PII_SENTINEL",
      errors: [
        {
          code: "001-0079",
          detail,
          fieldId: "description",
          detectedCategories: [
            "IT_FISCAL_CODE",
            "EMAIL_ADDRESS",
            "EMAIL_ADDRESS",
          ],
          raw: "RAW_PII_SENTINEL",
        },
      ],
    };
    const original = structuredClone(problem);
    logCapture.mockClear();
    errorCapture.mockClear();
    const config = { headers: new AxiosHeaders() };
    const error = new AxiosError(
      "RAW_PII_SENTINEL",
      undefined,
      config,
      undefined,
      { data: problem, status: 400, statusText: "Failure", headers: {}, config }
    );
    mockEserviceService.updatePublishedEServiceDescription = vi
      .fn()
      .mockRejectedValue(error);
    const res = await makeRequest(generateToken(authRole.M2M_ADMIN_ROLE));
    expect(res.status).toBe(400);
    expect(res.body).toEqual({
      type: problem.type,
      status: 400,
      title: problem.title,
      detail: problem.detail,
      correlationId: problem.correlationId,
      errors: [
        {
          code: "001-0079",
          detail:
            'The field "description" contains personal data: EMAIL_ADDRESS, IT_FISCAL_CODE. Remove this information and retry.',
          fieldId: "description",
          detectedCategories: ["EMAIL_ADDRESS", "IT_FISCAL_CODE"],
        },
      ],
    });
    expect(Object.keys(res.body.errors[0]).sort()).toEqual([
      "code",
      "detail",
      "detectedCategories",
      "fieldId",
    ]);
    expect(m2mGatewayApi.Problem.safeParse(res.body).success).toBe(true);
    expect(problem).toEqual(original);
    expect(error.response?.data).toBe(problem);
    const logs = JSON.stringify([
      ...logCapture.mock.calls,
      ...errorCapture.mock.calls,
    ]);
    for (const sentinel of [
      "RAW_PII_SENTINEL",
      "EMAIL_ADDRESS",
      "FUTURE_CATEGORY",
      "detectedCategories",
      "fieldId",
    ]) {
      expect(logs).not.toContain(sentinel);
    }
  });

  it("preserves ordinary body409 over HTTP400 without enriching metadata", async () => {
    const detail = "Technical Catalog detail";
    const problem = {
      type: "about:blank",
      status: 409,
      title: "Technical Catalog title",
      detail,
      errors: [
        {
          code: "001-0079",
          detail,
          fieldId: "description",
          detectedCategories: ["EMAIL_ADDRESS"],
        },
      ],
    };
    const config = { headers: new AxiosHeaders() };
    const error = new AxiosError(
      "RAW_PII_SENTINEL",
      undefined,
      config,
      undefined,
      { data: problem, status: 400, statusText: "Failure", headers: {}, config }
    );
    mockEserviceService.updatePublishedEServiceDescription = vi
      .fn()
      .mockRejectedValue(error);
    const res = await makeRequest(generateToken(authRole.M2M_ADMIN_ROLE));
    expect(res.status).toBe(409);
    expect(res.body.title).toBe(problem.title);
    expect(res.body.detail).toBe(problem.detail);
    expect(res.body.errors).toEqual([{ code: "001-0079", detail }]);
    expect(JSON.stringify(res.body)).not.toContain("RAW_PII_SENTINEL");
    expect(m2mGatewayApi.Problem.safeParse(res.body).success).toBe(true);
  });

  it.each([
    { name: "HTTP409/body400", httpStatus: 409 },
    { name: "HTTP400/body409", body: { status: 409 } },
    {
      name: "mixed codes",
      extraItem: { code: "001-0001", detail: "Technical ordinary error" },
    },
    { name: "partial field", item: { detectedCategories: undefined } },
    { name: "partial categories", item: { fieldId: undefined } },
    { name: "empty categories", item: { detectedCategories: [] } },
    { name: "wrong category type", item: { detectedCategories: [123] } },
    {
      name: "wrong categories container",
      item: { detectedCategories: "EMAIL_ADDRESS" },
    },
    { name: "empty category", item: { detectedCategories: [""] } },
    { name: "unexpected field", item: { fieldId: "name" } },
    {
      name: "mixed legacy and enriched",
      extraItem: {
        code: "001-0079",
        detail: "The description contains personal data",
      },
    },
    { name: "invalid envelope", body: { type: 123 } },
    { name: "invalid correlation", body: { correlationId: 123 } },
    { name: "invalid title type", body: { title: 123 } },
    { name: "invalid detail type", item: { detail: 123 } },
  ])(
    "uses ordinary base mapping for malformed PII candidate: $name",
    async ({ name, httpStatus, body, item, extraItem }) => {
      const detail = "The description contains personal data";
      const problem = {
        type: "about:blank",
        status: 400,
        title: "Personal data rejected",
        detail,
        correlationId: "catalog-correlation",
        raw: "RAW_PII_SENTINEL",
        ...body,
        errors: [
          {
            code: "001-0079",
            detail,
            fieldId: "description",
            detectedCategories: ["EMAIL_ADDRESS"],
            ...item,
          },
          ...(extraItem ? [extraItem] : []),
        ],
      };
      const original = structuredClone(problem);
      logCapture.mockClear();
      errorCapture.mockClear();
      const config = { headers: new AxiosHeaders() };
      const error = new AxiosError(
        "RAW_PII_SENTINEL",
        undefined,
        config,
        undefined,
        {
          data: problem,
          status: httpStatus ?? 400,
          statusText: "Failure",
          headers: {},
          config,
        }
      );
      if (
        [
          "invalid envelope",
          "invalid correlation",
          "invalid title type",
          "invalid detail type",
        ].includes(name)
      ) {
        await expectSanitizedFailure(error);
      } else {
        await expectOrdinaryFailure(error, problem.status, {
          type: problem.type,
          status: problem.status,
          title: problem.title,
          detail: problem.detail,
          correlationId: problem.correlationId,
          errors: problem.errors.map(({ code, detail }) => ({ code, detail })),
        });
      }
      expect(problem).toEqual(original);
    }
  );

  it.each([
    "response",
    "data",
    "errors",
    "code",
    "fieldId",
    "detectedCategories",
    "status",
  ])("sanitizes inspection getter failure: %s", async (property) => {
    const detail = "The description contains personal data";
    const item = {
      code: "001-0079",
      detail,
      fieldId: "description",
      detectedCategories: ["EMAIL_ADDRESS"],
    };
    const problem = {
      type: "about:blank",
      status: 400,
      title: "Personal data rejected",
      detail,
      errors: [item],
    };
    const config = { headers: new AxiosHeaders() };
    const response = {
      data: problem,
      status: 400,
      statusText: "Failure",
      headers: {},
      config,
    };
    const error = new AxiosError(
      "RAW_PII_SENTINEL",
      undefined,
      config,
      undefined,
      response
    );
    const target =
      property === "response"
        ? error
        : property === "data"
          ? response
          : property === "errors" || property === "status"
            ? problem
            : item;
    Object.defineProperty(target, property, {
      get: () => {
        throw new Error("RAW_PII_SENTINEL");
      },
    });
    if (property === "fieldId" || property === "detectedCategories") {
      await expectOrdinaryFailure(error, 400, {
        type: problem.type,
        status: problem.status,
        title: problem.title,
        detail,
        errors: [{ code: item.code, detail: item.detail }],
      });
    } else {
      await expectSanitizedFailure(error);
      expect(
        JSON.stringify([...logCapture.mock.calls, ...errorCapture.mock.calls])
      ).toContain("Invalid Catalog personal data rejection");
    }
  });

  async function expectOrdinaryFailure(
    error: AxiosError,
    status: number,
    expected: unknown
  ): Promise<void> {
    logCapture.mockClear();
    errorCapture.mockClear();
    mockEserviceService.updatePublishedEServiceDescription = vi
      .fn()
      .mockRejectedValue(error);
    const res = await makeRequest(generateToken(authRole.M2M_ADMIN_ROLE));
    expect(res.status).toBe(status);
    expect(res.body).toEqual(expected);
    expect(m2mGatewayApi.Problem.safeParse(res.body).success).toBe(true);
    const logs = JSON.stringify([
      ...logCapture.mock.calls,
      ...errorCapture.mock.calls,
    ]);
    expect(logs).toContain("The description contains personal data");
    for (const sentinel of [
      "RAW_PII_SENTINEL",
      "EMAIL_ADDRESS",
      "fieldId",
      "detectedCategories",
    ]) {
      expect(JSON.stringify(res.body)).not.toContain(sentinel);
      expect(logs).not.toContain(sentinel);
    }
  }

  async function expectSanitizedFailure(error: AxiosError): Promise<void> {
    logCapture.mockClear();
    errorCapture.mockClear();
    {
      mockEserviceService.updatePublishedEServiceDescription = vi
        .fn()
        .mockRejectedValue(error);
      const res = await makeRequest(generateToken(authRole.M2M_ADMIN_ROLE));
      expect(res.status).toBe(500);
      expect(res.body).toMatchObject({
        title: "Unexpected error",
        detail: "Unexpected error",
        errors: [{ code: "012-9991", detail: "Unexpected error" }],
      });
      expect(res.body.correlationId).not.toBe("catalog-correlation");
      expect(m2mGatewayApi.Problem.safeParse(res.body).success).toBe(true);
      const logs = JSON.stringify([
        ...logCapture.mock.calls,
        ...errorCapture.mock.calls,
      ]);
      expect(logs).toContain("Unexpected error");
      for (const sentinel of [
        "RAW_PII_SENTINEL",
        "EMAIL_ADDRESS",
        "detectedCategories",
        "fieldId",
      ]) {
        expect(JSON.stringify(res.body)).not.toContain(sentinel);
        expect(logs).not.toContain(sentinel);
      }
    }
  }

  it("keeps unrelated Catalog Problem passthrough unchanged", async () => {
    const problem = {
      type: "about:blank",
      status: 409,
      title: "Conflict",
      detail: "Ordinary conflict",
      correlationId: "catalog-ordinary-correlation",
      errors: [{ code: "001-0001", detail: "Ordinary conflict" }],
    };
    const config = { headers: new AxiosHeaders() };
    const error = new AxiosError(
      "Catalog request failed",
      undefined,
      config,
      undefined,
      { data: problem, status: 409, statusText: "Failure", headers: {}, config }
    );
    mockEserviceService.updatePublishedEServiceDescription = vi
      .fn()
      .mockRejectedValue(error);
    const res = await makeRequest(generateToken(authRole.M2M_ADMIN_ROLE));
    expect(res.status).toBe(409);
    expect(res.body).toEqual(problem);
    expect(m2mGatewayApi.Problem.safeParse(res.body).success).toBe(true);
    expect(error.response?.data).toBe(problem);
  });

  // Real generated Catalog client, metadata plugin, Axios interceptors and service.
  // Auth/DPoP and audit retain the owning API fixture's mocks; no DB is involved.
  async function withCatalogHttp(
    status: number,
    responseBody: unknown,
    test: (calls: string[]) => Promise<void>
  ): Promise<void> {
    const calls: string[] = [];
    const original = mockEserviceService.updatePublishedEServiceDescription;
    const server = createServer((req, res) => {
      calls.push(`${req.method} ${req.url}`);
      req.resume();
      res.writeHead(status, { "Content-Type": "application/json" });
      res.end(JSON.stringify(responseBody));
    });
    try {
      await new Promise<void>((resolve, reject) => {
        server.once("error", reject);
        server.listen(0, "127.0.0.1", resolve);
      });
      const port = (server.address() as AddressInfo).port;
      const catalogProcessClient = createZodiosClientEnhancedWithMetadata(
        catalogApi.createProcessApiClient,
        `http://127.0.0.1:${port}`
      );
      const service = eserviceServiceBuilder(
        { catalogProcessClient } as PagoPAInteropBeClients,
        {} as FileManager
      );
      mockEserviceService.updatePublishedEServiceDescription =
        service.updatePublishedEServiceDescription;
      logCapture.mockClear();
      errorCapture.mockClear();
      await test(calls);
    } finally {
      mockEserviceService.updatePublishedEServiceDescription = original;
      await new Promise<void>((resolve, reject) => {
        if (!server.listening) {
          resolve();
          return;
        }
        server.close((error) => (error ? reject(error) : resolve()));
        server.closeAllConnections();
      });
    }
  }

  it.each([
    {
      name: "enriched",
      malformed: false,
      legacy: false,
      httpStatus: 400,
      expectedStatus: 400,
    },
    {
      name: "legacy",
      malformed: false,
      legacy: true,
      httpStatus: 400,
      expectedStatus: 400,
    },
    {
      name: "partial pair",
      malformed: true,
      legacy: false,
      httpStatus: 400,
      expectedStatus: 400,
    },
    {
      name: "inconsistent HTTP status",
      malformed: false,
      legacy: false,
      httpStatus: 409,
      expectedStatus: 400,
    },
  ])(
    "real Catalog HTTP privacy and no-polling: $name",
    async ({ malformed, legacy, httpStatus, expectedStatus }) => {
      const metadata = legacy
        ? {}
        : {
            fieldId: "description",
            detectedCategories: malformed
              ? undefined
              : ["IT_FISCAL_CODE", "EMAIL_ADDRESS", "EMAIL_ADDRESS"],
          };
      const problem = {
        type: "about:blank",
        status: 400,
        title: "Personal data rejected",
        detail: "The description contains personal data",
        correlationId: "catalog-correlation",
        arbitraryExtra: "RAW_PII_SENTINEL",
        errors: [
          {
            code: "001-0079",
            detail: "The description contains personal data",
            ...metadata,
            snippet: "RAW_PII_SENTINEL",
            offset: 7,
            confidence: 0.9,
          },
        ],
      };
      await withCatalogHttp(httpStatus, problem, async (calls) => {
        const res = await makeRequest(
          generateToken(authRole.M2M_ADMIN_ROLE),
          mockEService.id,
          { description: "RAW_INPUT_SENTINEL" }
        );
        expect(res.status).toBe(expectedStatus);
        expect(m2mGatewayApi.Problem.safeParse(res.body).success).toBe(true);
        expect(calls).toEqual([
          `POST /eservices/${mockEService.id}/description/update`,
        ]);
        if (expectedStatus === 400) {
          expect(res.body).toEqual({
            type: "about:blank",
            status: 400,
            title: "Personal data rejected",
            detail: "The description contains personal data",
            correlationId: "catalog-correlation",
            errors:
              legacy || malformed || httpStatus !== 400
                ? [
                    {
                      code: "001-0079",
                      detail: "The description contains personal data",
                    },
                  ]
                : [
                    {
                      code: "001-0079",
                      detail:
                        'The field "description" contains personal data: EMAIL_ADDRESS, IT_FISCAL_CODE. Remove this information and retry.',
                      fieldId: "description",
                      detectedCategories: ["EMAIL_ADDRESS", "IT_FISCAL_CODE"],
                    },
                  ],
          });
          if (legacy || malformed || httpStatus !== 400) {
            expect(res.body.errors[0]).not.toHaveProperty("fieldId");
            expect(res.body.errors[0]).not.toHaveProperty("detectedCategories");
          } else {
            expect(Object.keys(res.body.errors[0]).sort()).toEqual([
              "code",
              "detail",
              "detectedCategories",
              "fieldId",
            ]);
          }
        } else {
          expect(res.body).toMatchObject({
            title: "Unexpected error",
            detail: "Unexpected error",
            errors: [{ code: "012-9991", detail: "Unexpected error" }],
          });
          expect(res.body.correlationId).not.toBe("catalog-correlation");
        }
        const logs = JSON.stringify([
          ...logCapture.mock.calls,
          ...errorCapture.mock.calls,
        ]);
        expect(logs).toContain("[Error] POST http://127.0.0.1:");
        expect(logs).toContain(`${httpStatus}:`);
        expect(logs).toContain("Updating description for published E-Service");
        expect(logs).toContain("The description contains personal data");
        for (const sentinel of [
          "RAW_PII_SENTINEL",
          "RAW_INPUT_SENTINEL",
          "snippet",
          "confidence",
          "arbitraryExtra",
        ]) {
          expect(JSON.stringify(res.body)).not.toContain(sentinel);
          expect(logs).not.toContain(sentinel);
        }
        for (const metadataName of [
          "EMAIL_ADDRESS",
          "IT_FISCAL_CODE",
          "fieldId",
          "detectedCategories",
        ]) {
          expect(logs).not.toContain(metadataName);
        }
      });
    }
  );

  const makeRequest = async (
    token: string,
    eserviceId: string = mockEService.id,
    body: m2mGatewayApi.EServiceDescriptionUpdateSeed = mockSeed
  ) =>
    request(api)
      .patch(`${appBasePath}/eservices/${eserviceId}/description`)
      .set("Authorization", `Bearer ${token}`)
      .set("Content-Type", "application/merge-patch+json")
      .send(body);

  const authorizedRoles: AuthRole[] = [authRole.M2M_ADMIN_ROLE];
  it.each(authorizedRoles)(
    "Should return 200 and perform service calls for user with role %s",
    async (role) => {
      mockEserviceService.updatePublishedEServiceDescription = vi
        .fn()
        .mockResolvedValue(mockM2MEService);

      const token = generateToken(role);
      const res = await makeRequest(token);

      expect(res.status).toBe(200);
      expect(res.body).toEqual(mockM2MEService);
      expect(
        mockEserviceService.updatePublishedEServiceDescription
      ).toHaveBeenCalledWith(
        mockEService.id,
        mockSeed,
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

  it("Should return 400 if passed an invalid eservice id", async () => {
    const token = generateToken(authRole.M2M_ADMIN_ROLE);
    const res = await makeRequest(token, "invalidEServiceId");
    expect(res.status).toBe(400);
  });

  it.each([
    { invalidParam: "invalidValue" },
    { ...mockSeed, extraParam: -1 },
    { ...mockSeed, isConsumerDelegable: "invalid" },
  ])("Should return 400 if passed invalid seed (seed #%#)", async (seed) => {
    const token = generateToken(authRole.M2M_ADMIN_ROLE);
    const res = await makeRequest(
      token,
      mockEService.id,
      seed as m2mGatewayApi.EServiceDescriptionUpdateSeed
    );

    expect(res.status).toBe(400);
  });

  it.each([
    missingMetadata(),
    pollingMaxRetriesExceeded(
      config.defaultPollingMaxRetries,
      config.defaultPollingRetryDelay
    ),
  ])("Should return 500 in case of $code error", async (error) => {
    mockEserviceService.updatePublishedEServiceDescription = vi
      .fn()
      .mockRejectedValue(error);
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
    "Should return 500 when API model parsing fails for response (resp #%#)",
    async (resp) => {
      mockEserviceService.updatePublishedEServiceDescription = vi
        .fn()
        .mockResolvedValue(resp);
      const token = generateToken(authRole.M2M_ADMIN_ROLE);
      const res = await makeRequest(token);

      expect(res.status).toBe(500);
    }
  );
});
