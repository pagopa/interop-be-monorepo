/* eslint-disable @typescript-eslint/explicit-function-return-type */
import { bffApi } from "pagopa-interop-api-clients";
import { authRole } from "pagopa-interop-commons";
import { generateToken } from "pagopa-interop-commons-test";
import { featureFlagNotEnabled, generateId } from "pagopa-interop-models";
import request from "supertest";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { appBasePath } from "../../../src/config/appBasePath.js";
import { api, services } from "../../vitest.api.setup.js";

describe("API GET /producers/dashboard test", () => {
  const mockDashboard: bffApi.ProducerDashboard = {
    eservices: {
      total: 4,
      published: 1,
      suspended: 1,
      archiving: 1,
      archivingSuspended: 1,
    },
    pendingAgreements: 2,
    waitingForApprovalPurposes: 3,
    consumersWithActiveOrSuspendedAgreements: 4,
    alignment: {
      aligned: 3,
      agreementWithoutPurposes: 1,
      purposesWithoutAgreement: 2,
    },
    averageActivePurposesPerEService: 1.5,
  };

  beforeEach(() => {
    services.producerDashboardService.getProducerDashboard = vi
      .fn()
      .mockResolvedValue(mockDashboard);
  });

  const makeRequest = async (token: string) =>
    request(api)
      .get(`${appBasePath}/producers/dashboard`)
      .set("Authorization", `Bearer ${token}`)
      .set("X-Correlation-Id", generateId())
      .send();

  it("Should return 200 for user with role Admin", async () => {
    const res = await makeRequest(generateToken(authRole.ADMIN_ROLE));
    expect(res.status).toBe(200);
    expect(res.body).toEqual(mockDashboard);
    expect(
      services.producerDashboardService.getProducerDashboard
    ).toHaveBeenCalledOnce();
  });

  it("Should return 501 if the feature flag is not enabled", async () => {
    services.producerDashboardService.getProducerDashboard = vi
      .fn()
      .mockRejectedValue(featureFlagNotEnabled("featureFlagProducerDashboard"));
    const res = await makeRequest(generateToken(authRole.ADMIN_ROLE));
    expect(res.status).toBe(501);
  });

  it("Should return 500 for an unexpected error", async () => {
    services.producerDashboardService.getProducerDashboard = vi
      .fn()
      .mockRejectedValue(new Error("Unexpected catalog error"));
    const res = await makeRequest(generateToken(authRole.ADMIN_ROLE));
    expect(res.status).toBe(500);
  });
});
