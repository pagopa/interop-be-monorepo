/* eslint-disable @typescript-eslint/explicit-function-return-type */
import { catalogApi } from "pagopa-interop-api-clients";
import { AuthRole, authRole } from "pagopa-interop-commons";
import { generateToken } from "pagopa-interop-commons-test";
import {
  DescriptorId,
  descriptorState,
  EServiceId,
  featureFlagNotEnabled,
  generateId,
  operationForbidden,
} from "pagopa-interop-models";
import request from "supertest";
import { beforeEach, describe, expect, it, vi } from "vitest";

import {
  eServiceDescriptorNotFound,
  eServiceNotFound,
  notValidDescriptorState,
} from "../../src/model/domain/errors.js";
import { api, catalogService } from "../vitest.api.setup.js";

describe("API GET /producers/eservices/{eserviceId}/descriptors/{descriptorId}/monitoring/archivingAgreements", () => {
  const eserviceId = generateId<EServiceId>();
  const descriptorId = generateId<DescriptorId>();
  const mockResponse: catalogApi.ProducerEServiceMonitoringArchivingAgreements =
    {
      eservice: { id: eserviceId, name: "Anagrafe" },
      version: "2",
      otherVersions: [{ descriptorId: generateId(), version: "1" }],
      archivableOn: new Date().toJSON(),
      results: [
        {
          agreement: { id: generateId(), state: "ACTIVE" },
          consumer: { id: generateId(), name: "Comune di Roma", kind: "PA" },
          submittedAt: new Date().toJSON(),
        },
      ],
      pagination: { offset: 0, limit: 10, totalCount: 1 },
    };
  const authorizedRoles: AuthRole[] = [
    authRole.ADMIN_ROLE,
    authRole.SUPPORT_ROLE,
    authRole.API_ROLE,
    authRole.VIEWER_ROLE,
  ];
  const defaultQuery = { offset: 0, limit: 10 };

  const makeRequest = (
    token: string,
    query: Record<string, unknown> = defaultQuery,
    pathEServiceId: string = eserviceId,
    pathDescriptorId: string = descriptorId
  ) =>
    request(api)
      .get(
        `/producers/eservices/${pathEServiceId}/descriptors/${pathDescriptorId}/monitoring/archivingAgreements`
      )
      .set("Authorization", `Bearer ${token}`)
      .set("X-Correlation-Id", generateId())
      .query(query);

  beforeEach(() => {
    catalogService.getProducerEServiceMonitoringArchivingAgreements = vi
      .fn()
      .mockResolvedValue(mockResponse);
  });

  it.each(authorizedRoles)(
    "Should return 200 for user with role %s",
    async (role) => {
      const res = await makeRequest(generateToken(role));
      expect(res.status).toBe(200);
      expect(res.body).toEqual(mockResponse);
    }
  );

  it("Should pass the path and query parameters to the service", async () => {
    const query = { offset: 10, limit: 20, q: "Roma", sortBy: "NAME_ASC" };
    const res = await makeRequest(generateToken(authRole.ADMIN_ROLE), query);
    expect(res.status).toBe(200);
    expect(
      catalogService.getProducerEServiceMonitoringArchivingAgreements
    ).toHaveBeenCalledWith(eserviceId, descriptorId, query, expect.anything());
  });

  it.each(
    Object.values(authRole).filter((role) => !authorizedRoles.includes(role))
  )("Should return 403 for user with role %s", async (role) => {
    const res = await makeRequest(generateToken(role));
    expect(res.status).toBe(403);
    expect(
      catalogService.getProducerEServiceMonitoringArchivingAgreements
    ).not.toHaveBeenCalled();
  });

  it.each([
    { error: eServiceNotFound(eserviceId), expectedStatus: 404 },
    {
      error: eServiceDescriptorNotFound(eserviceId, descriptorId),
      expectedStatus: 404,
    },
    { error: operationForbidden, expectedStatus: 403 },
    {
      error: notValidDescriptorState(descriptorId, descriptorState.published),
      expectedStatus: 400,
    },
    {
      error: featureFlagNotEnabled("featureFlagProducerDashboard"),
      expectedStatus: 501,
    },
    { error: new Error("Unexpected error"), expectedStatus: 500 },
  ])(
    "Should return $expectedStatus for $error.code",
    async ({ error, expectedStatus }) => {
      catalogService.getProducerEServiceMonitoringArchivingAgreements = vi
        .fn()
        .mockRejectedValue(error);
      const res = await makeRequest(generateToken(authRole.ADMIN_ROLE));
      expect(res.status).toBe(expectedStatus);
    }
  );

  it.each([
    [{}, eserviceId, descriptorId],
    [{ limit: 10 }, eserviceId, descriptorId],
    [{ offset: 0 }, eserviceId, descriptorId],
    [{ ...defaultQuery, offset: -1 }, eserviceId, descriptorId],
    [{ ...defaultQuery, offset: "invalid" }, eserviceId, descriptorId],
    [{ ...defaultQuery, limit: 0 }, eserviceId, descriptorId],
    [{ ...defaultQuery, limit: 51 }, eserviceId, descriptorId],
    [{ ...defaultQuery, sortBy: "INVALID" }, eserviceId, descriptorId],
    [defaultQuery, "invalid", descriptorId],
    [defaultQuery, eserviceId, "invalid"],
  ])(
    "Should return 400 if passed invalid params: %s (eserviceId: %s, descriptorId: %s)",
    async (query, pathEServiceId, pathDescriptorId) => {
      const res = await makeRequest(
        generateToken(authRole.ADMIN_ROLE),
        query,
        pathEServiceId,
        pathDescriptorId
      );
      expect(res.status).toBe(400);
      expect(
        catalogService.getProducerEServiceMonitoringArchivingAgreements
      ).not.toHaveBeenCalled();
    }
  );
});
