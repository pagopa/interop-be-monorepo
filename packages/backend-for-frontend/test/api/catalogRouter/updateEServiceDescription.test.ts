/* eslint-disable @typescript-eslint/explicit-function-return-type */
import { AxiosError, AxiosHeaders } from "axios";
import { bffApi } from "pagopa-interop-api-clients";
import { authRole } from "pagopa-interop-commons";
import { generateToken } from "pagopa-interop-commons-test";
import { EServiceId, generateId } from "pagopa-interop-models";
import request from "supertest";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { appBasePath } from "../../../src/config/appBasePath.js";
import {
  getMockBffApiCreatedResource,
  getMockBffApiEServiceDescriptionUpdateSeed,
  getMockCatalogApiEService,
} from "../../mockUtils.js";
import { api, clients } from "../../vitest.api.setup.js";

describe("API POST /eservices/:eServiceId/description/update", () => {
  const mockEServiceDescriptionUpdateSeed =
    getMockBffApiEServiceDescriptionUpdateSeed();
  const mockEService = getMockCatalogApiEService();
  const mockCreatedResource = getMockBffApiCreatedResource(mockEService.id);

  beforeEach(() => {
    clients.catalogProcessClient.updateEServiceDescription = vi
      .fn()
      .mockResolvedValue(mockEService);
  });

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
        errors: [{ code: status === 400 ? "001-0079" : "001-0079", detail }],
      };
      const config = { headers: new AxiosHeaders() };
      const error = new AxiosError(
        "Catalog request failed",
        undefined,
        config,
        undefined,
        { data: problem, status, statusText: "Failure", headers: {}, config }
      );
      clients.catalogProcessClient.updateEServiceDescription = vi
        .fn()
        .mockRejectedValue(error);
      const res = await makeRequest(generateToken(authRole.ADMIN_ROLE));
      expect(res.status).toBe(status);
      if (status === 400) {
        expect(res.body).toEqual(problem);
      } else {
        expect(res.body).toMatchObject({
          type: "about:blank",
          status: 500,
          title: "Unexpected error",
          detail: "Unexpected error",
          errors: [{ code: "008-9991", detail: "Unexpected error" }],
        });
        expect(JSON.stringify(res.body)).not.toContain("001-0079");
      }
    }
  );

  const makeRequest = async (
    token: string,
    eServiceId: EServiceId = mockEService.id,
    body: bffApi.EServiceDescriptionUpdateSeed = mockEServiceDescriptionUpdateSeed
  ) =>
    request(api)
      .post(`${appBasePath}/eservices/${eServiceId}/description/update`)
      .set("Authorization", `Bearer ${token}`)
      .set("X-Correlation-Id", generateId())
      .send(body);

  it("Should return 200 if no error is thrown", async () => {
    const token = generateToken(authRole.ADMIN_ROLE);
    const res = await makeRequest(token);
    expect(res.status).toBe(200);
    expect(res.body).toEqual(mockCreatedResource);
  });

  it.each([
    { eServiceId: "invalid" as EServiceId },
    { body: {} },
    {
      body: {
        ...mockEServiceDescriptionUpdateSeed,
        extraField: 1,
      },
    },
  ])(
    "Should return 400 if passed an invalid parameter",
    async ({ eServiceId, body }) => {
      const token = generateToken(authRole.ADMIN_ROLE);
      const res = await makeRequest(
        token,
        eServiceId,
        body as bffApi.EServiceDescriptionUpdateSeed
      );
      expect(res.status).toBe(400);
    }
  );
});
