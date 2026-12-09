/* eslint-disable @typescript-eslint/explicit-function-return-type */
import { bffApi } from "pagopa-interop-api-clients";
import { authRole } from "pagopa-interop-commons";
import { generateToken } from "pagopa-interop-commons-test";
import { featureFlagNotEnabled, generateId } from "pagopa-interop-models";
import request from "supertest";
import { describe, it, expect, vi, beforeEach } from "vitest";

import { appBasePath } from "../../../src/config/appBasePath.js";
import { api, services } from "../../vitest.api.setup.js";

describe("API GET /producers/dashboard/archiving test", () => {
  const mockArchiving: bffApi.MonitoringArchiving = {
    results: [
      {
        eservice: { id: generateId(), name: "Anagrafe" },
        consumersCount: 15,
        archivableOn: new Date().toJSON(),
      },
      {
        eservice: { id: generateId(), name: "Registro" },
        descriptorId: generateId(),
        version: "2",
        consumersCount: 4,
        archivableOn: new Date().toJSON(),
      },
    ],
    pagination: { offset: 0, limit: 10, totalCount: 2 },
  };

  beforeEach(() => {
    services.producerDashboardService.getProducerDashboardArchiving = vi
      .fn()
      .mockResolvedValue(mockArchiving);
  });

  const makeRequest = async (
    token: string,
    query: Record<string, unknown> = { offset: 0, limit: 10 }
  ) =>
    request(api)
      .get(`${appBasePath}/producers/dashboard/archiving`)
      .set("Authorization", `Bearer ${token}`)
      .set("X-Correlation-Id", generateId())
      .query(query)
      .send();

  it("Should return 200 for user with role Admin", async () => {
    const res = await makeRequest(generateToken(authRole.ADMIN_ROLE));
    expect(res.status).toBe(200);
    expect(res.body).toEqual(mockArchiving);
    expect(
      services.producerDashboardService.getProducerDashboardArchiving
    ).toHaveBeenCalledWith({ offset: 0, limit: 10 }, expect.anything());
  });

  it("Should return 501 if the feature flag is not enabled", async () => {
    services.producerDashboardService.getProducerDashboardArchiving = vi
      .fn()
      .mockRejectedValue(featureFlagNotEnabled("featureFlagProducerDashboard"));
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
  ])("Should return 400 if passed invalid data: %s", async (query) => {
    const res = await makeRequest(generateToken(authRole.ADMIN_ROLE), query);
    expect(res.status).toBe(400);
  });
});
