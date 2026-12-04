/* eslint-disable @typescript-eslint/explicit-function-return-type */
import { catalogApi } from "pagopa-interop-api-clients";
import { AuthRole, authRole } from "pagopa-interop-commons";
import { generateToken } from "pagopa-interop-commons-test";
import {
  DescriptorId,
  EServiceId,
  featureFlagNotEnabled,
  generateId,
  ListResult,
} from "pagopa-interop-models";
import request from "supertest";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { ArchivingRow } from "../../src/model/domain/models.js";
import { api, catalogService } from "../vitest.api.setup.js";

describe("GET /producers/dashboard/archiving", () => {
  const archivableOn = new Date();
  const rows: ListResult<ArchivingRow> = {
    results: [
      {
        eserviceId: generateId<EServiceId>(),
        eserviceName: "E-service archived as a whole",
        descriptorId: undefined,
        version: undefined,
        consumersCount: 3,
        archivableOn,
      },
      {
        eserviceId: generateId<EServiceId>(),
        eserviceName: "E-service",
        descriptorId: generateId<DescriptorId>(),
        version: "2",
        consumersCount: 1,
        archivableOn,
      },
    ],
    totalCount: 2,
  };
  const expected: catalogApi.MonitoringArchiving = {
    results: [
      {
        eservice: {
          id: rows.results[0].eserviceId,
          name: rows.results[0].eserviceName,
        },
        consumersCount: 3,
        archivableOn: archivableOn.toJSON(),
      },
      {
        eservice: {
          id: rows.results[1].eserviceId,
          name: rows.results[1].eserviceName,
        },
        descriptorId: rows.results[1].descriptorId,
        version: "2",
        consumersCount: 1,
        archivableOn: archivableOn.toJSON(),
      },
    ],
    pagination: { offset: 0, limit: 10, totalCount: 2 },
  };
  const defaultQuery = { offset: 0, limit: 10 };
  const authorizedRoles: AuthRole[] = [
    authRole.ADMIN_ROLE,
    authRole.SUPPORT_ROLE,
    authRole.API_ROLE,
    authRole.VIEWER_ROLE,
  ];
  const makeRequest = (token: string, query: object = defaultQuery) =>
    request(api)
      .get("/producers/dashboard/archiving")
      .set("Authorization", `Bearer ${token}`)
      .set("X-Correlation-Id", generateId())
      .query(query);

  beforeEach(() => {
    catalogService.getProducerDashboardArchiving = vi
      .fn()
      .mockResolvedValue(rows);
  });

  it.each(authorizedRoles)(
    "Should return 200 for user with role %s",
    async (role) => {
      const res = await makeRequest(generateToken(role));
      expect(res.status).toBe(200);
      expect(res.body).toEqual(expected);
      expect(catalogService.getProducerDashboardArchiving).toHaveBeenCalledWith(
        defaultQuery,
        expect.anything()
      );
    }
  );

  it.each(
    Object.values(authRole).filter((role) => !authorizedRoles.includes(role))
  )("Should return 403 for user with role %s", async (role) => {
    const res = await makeRequest(generateToken(role));
    expect(res.status).toBe(403);
    expect(catalogService.getProducerDashboardArchiving).not.toHaveBeenCalled();
  });

  it("Should return 501 if the feature flag is not enabled", async () => {
    vi.mocked(catalogService.getProducerDashboardArchiving).mockRejectedValue(
      featureFlagNotEnabled("featureFlagProducerDashboard")
    );
    const res = await makeRequest(generateToken(authRole.ADMIN_ROLE));
    expect(res.status).toBe(501);
  });

  it.each([
    {},
    { offset: 0 },
    { limit: 10 },
    { offset: -1, limit: 10 },
    { offset: 0, limit: 0 },
    { offset: 0, limit: 51 },
    { offset: "invalid", limit: 10 },
  ])("Should return 400 if passed invalid query %s", async (query) => {
    const res = await makeRequest(generateToken(authRole.ADMIN_ROLE), query);
    expect(res.status).toBe(400);
  });

  it("Should return 500 for unexpected errors", async () => {
    vi.mocked(catalogService.getProducerDashboardArchiving).mockRejectedValue(
      new Error("Unexpected error")
    );
    const res = await makeRequest(generateToken(authRole.ADMIN_ROLE));
    expect(res.status).toBe(500);
  });
});
