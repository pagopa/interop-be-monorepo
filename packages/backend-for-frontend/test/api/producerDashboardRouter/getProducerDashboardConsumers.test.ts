/* eslint-disable @typescript-eslint/explicit-function-return-type */
import { bffApi } from "pagopa-interop-api-clients";
import { authRole } from "pagopa-interop-commons";
import { generateToken } from "pagopa-interop-commons-test";
import { featureFlagNotEnabled, generateId } from "pagopa-interop-models";
import request from "supertest";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { appBasePath } from "../../../src/config/appBasePath.js";
import { api, services } from "../../vitest.api.setup.js";

describe("API GET /producers/dashboard/consumers", () => {
  const consumers: bffApi.ProducerDashboardConsumers = {
    totalConsumers: 2,
    results: [
      {
        consumer: { id: generateId(), name: "Comune di Roma", kind: "PA" },
        eservicesCount: 3,
        activePurposesCount: 5,
      },
    ],
    pagination: { offset: 0, limit: 5, totalCount: 1 },
  };

  beforeEach(() => {
    services.producerDashboardService.getProducerDashboardConsumers = vi
      .fn()
      .mockResolvedValue(consumers);
  });

  const makeRequest = (
    query: Record<string, unknown> = { offset: 0, limit: 10 }
  ) =>
    request(api)
      .get(`${appBasePath}/producers/dashboard/consumers`)
      .set("Authorization", `Bearer ${generateToken(authRole.ADMIN_ROLE)}`)
      .set("X-Correlation-Id", generateId())
      .query(query);

  it("passes the query to the service", async () => {
    const res = await makeRequest({
      offset: 0,
      limit: 5,
      q: "Comune",
      sortBy: "ESERVICES_COUNT_ASC",
    });

    expect(res.status).toBe(200);
    expect(res.body).toEqual(consumers);
    expect(
      services.producerDashboardService.getProducerDashboardConsumers
    ).toHaveBeenCalledWith(
      { offset: 0, limit: 5, q: "Comune", sortBy: "ESERVICES_COUNT_ASC" },
      expect.anything()
    );
  });

  it("returns 501 when the feature flag is not enabled", async () => {
    services.producerDashboardService.getProducerDashboardConsumers = vi
      .fn()
      .mockRejectedValue(featureFlagNotEnabled("featureFlagProducerDashboard"));
    const res = await makeRequest();
    expect(res.status).toBe(501);
  });

  it.each([
    {},
    { offset: 0 },
    { limit: 10 },
    { offset: -1, limit: 10 },
    { offset: 0, limit: 0 },
    { offset: 0, limit: 51 },
    { offset: 0, limit: 10, sortBy: "invalid" },
  ])("returns 400 for invalid query: %s", async (query) => {
    const res = await makeRequest(query);
    expect(res.status).toBe(400);
  });
});
