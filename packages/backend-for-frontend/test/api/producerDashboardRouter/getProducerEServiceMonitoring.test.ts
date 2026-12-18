/* eslint-disable @typescript-eslint/explicit-function-return-type */
import { bffApi } from "pagopa-interop-api-clients";
import { authRole } from "pagopa-interop-commons";
import { generateToken } from "pagopa-interop-commons-test";
import { featureFlagNotEnabled, generateId } from "pagopa-interop-models";
import request from "supertest";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { appBasePath } from "../../../src/config/appBasePath.js";
import { config } from "../../../src/config/config.js";
import { api, services } from "../../vitest.api.setup.js";

describe("API GET /producers/eservices/{eserviceId}/descriptors/{descriptorId}/monitoring test", () => {
  const eserviceId = generateId();
  const descriptorId = generateId();
  const mockMonitoring: bffApi.ProducerEServiceMonitoring = {
    approvedDailyCalls: 9000,
    dailyCallsTotal: 10000,
    percentage: 90,
    waitingForApprovalNewPurposes: 2,
    waitingForApprovalQuotaChanges: 1,
    consumersByVersion: {
      total: 6,
      versions: [{ descriptorId, version: "1", consumersCount: 6 }],
    },
    consumersByKind: { total: 6, pa: 4, gspScp: 1, private: 1 },
    pendingAgreements: 3,
  };

  beforeEach(() => {
    config.featureFlagProducerDashboard = true;
    services.producerDashboardService.getProducerEServiceMonitoring = vi
      .fn()
      .mockResolvedValue(mockMonitoring);
  });

  afterEach(() => {
    config.featureFlagProducerDashboard = false;
  });

  const makeRequest = async (
    token: string,
    eserviceIdParam: string = eserviceId,
    descriptorIdParam: string = descriptorId
  ) =>
    request(api)
      .get(
        `${appBasePath}/producers/eservices/${eserviceIdParam}/descriptors/${descriptorIdParam}/monitoring`
      )
      .set("Authorization", `Bearer ${token}`)
      .set("X-Correlation-Id", generateId())
      .send();

  it("Should return 200 for user with role Admin", async () => {
    const res = await makeRequest(generateToken(authRole.ADMIN_ROLE));
    expect(res.status).toBe(200);
    expect(res.body).toEqual(mockMonitoring);
    expect(
      services.producerDashboardService.getProducerEServiceMonitoring
    ).toHaveBeenCalledWith(eserviceId, descriptorId, expect.anything());
  });

  it("Should return 501 if the feature flag is not enabled", async () => {
    services.producerDashboardService.getProducerEServiceMonitoring = vi
      .fn()
      .mockRejectedValue(featureFlagNotEnabled("featureFlagProducerDashboard"));
    const res = await makeRequest(generateToken(authRole.ADMIN_ROLE));
    expect(res.status).toBe(501);
  });

  it.each([
    { eserviceIdParam: "invalid", descriptorIdParam: descriptorId },
    { eserviceIdParam: eserviceId, descriptorIdParam: "invalid" },
  ])(
    "Should return 400 if passed invalid path params: %s",
    async ({ eserviceIdParam, descriptorIdParam }) => {
      const res = await makeRequest(
        generateToken(authRole.ADMIN_ROLE),
        eserviceIdParam,
        descriptorIdParam
      );
      expect(res.status).toBe(400);
    }
  );
});
