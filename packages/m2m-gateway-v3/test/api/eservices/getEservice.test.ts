import { AxiosError, AxiosHeaders } from "axios";
import { m2mGatewayApiV3 } from "pagopa-interop-api-clients";
import { AuthRole, authRole } from "pagopa-interop-commons";
import {
  generateToken,
  getMockedApiEservice,
  getMockDPoPProof,
} from "pagopa-interop-commons-test";
import request from "supertest";
import { describe, it, expect, vi } from "vitest";

import { toM2MGatewayApiEService } from "../../../src/api/eserviceApiConverter.js";
import { appBasePath } from "../../../src/config/appBasePath.js";
import { api, mockEserviceService } from "../../vitest.api.setup.js";

describe("GET /eservices/:eserviceId router test", () => {
  const mockApiEservice = getMockedApiEservice();
  const mockM2MEserviceResponse: m2mGatewayApiV3.EService =
    toM2MGatewayApiEService(mockApiEservice);

  const makeRequest = async (token: string, eserviceId: string) =>
    request(api)
      .get(`${appBasePath}/eservices/${eserviceId}`)
      .set("Authorization", `DPoP ${token}`)
      .set("DPoP", (await getMockDPoPProof()).dpopProofJWS)
      .send();

  it("strips metadata on an ordinary route without the prevention converter", async () => {
    const detail = "Technical Catalog detail";
    const problem = {
      type: "about:blank",
      status: 400,
      title: "Bad Request",
      detail,
      correlationId: "catalog-ordinary-correlation",
      errors: [
        {
          code: "001-0079",
          detail,
          fieldId: "description",
          detectedCategories: ["EMAIL_ADDRESS"],
          raw: "RAW_PII_SENTINEL",
        },
      ],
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
    mockEserviceService.getEService = vi.fn().mockRejectedValue(error);

    const res = await makeRequest(
      generateToken(authRole.M2M_ADMIN_ROLE),
      mockApiEservice.id
    );

    expect(res.status).toBe(400);
    expect(res.body).toEqual({
      type: "about:blank",
      status: 400,
      title: "Bad Request",
      detail,
      correlationId: "catalog-ordinary-correlation",
      errors: [{ code: "001-0079", detail }],
    });
    expect(m2mGatewayApiV3.Problem.safeParse(res.body).success).toBe(true);
    expect(problem).toEqual(original);
    expect(error.response?.data).toBe(problem);
  });

  const authorizedRoles: AuthRole[] = [
    authRole.M2M_ROLE,
    authRole.M2M_ADMIN_ROLE,
  ];
  it.each(authorizedRoles)(
    "Should return 200 and perform service calls for user with role %s",
    async (role) => {
      mockEserviceService.getEService = vi
        .fn()
        .mockResolvedValue(mockM2MEserviceResponse);

      const token = generateToken(role);
      const res = await makeRequest(token, mockApiEservice.id);

      expect(res.status).toBe(200);
      expect(res.body).toEqual(mockM2MEserviceResponse);
    }
  );

  it.each(
    Object.values(authRole).filter((role) => !authorizedRoles.includes(role))
  )("Should return 403 for user with role %s", async (role) => {
    const token = generateToken(role);
    const res = await makeRequest(token, mockApiEservice.id);
    expect(res.status).toBe(403);
  });

  it("Should return 400 if passed an invalid eservice id", async () => {
    const token = generateToken(authRole.M2M_ADMIN_ROLE);
    const res = await makeRequest(token, "invalidId");

    expect(res.status).toBe(400);
  });

  it.each([
    { ...mockM2MEserviceResponse, id: undefined },
    { ...mockM2MEserviceResponse, invalidParam: "invalidValue" },
    { ...mockM2MEserviceResponse, createdAt: undefined },
  ])(
    "Should return 500 when API model parsing fails for response",
    async (resp) => {
      mockEserviceService.getEService = vi.fn().mockResolvedValueOnce(resp);
      const token = generateToken(authRole.M2M_ADMIN_ROLE);
      const res = await makeRequest(token, mockApiEservice.id);

      expect(res.status).toBe(500);
    }
  );
});
