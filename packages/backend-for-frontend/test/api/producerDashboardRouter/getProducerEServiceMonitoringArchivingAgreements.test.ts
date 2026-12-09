/* eslint-disable @typescript-eslint/explicit-function-return-type */
import { bffApi } from "pagopa-interop-api-clients";
import { authRole } from "pagopa-interop-commons";
import { generateToken } from "pagopa-interop-commons-test";
import {
  DescriptorId,
  EServiceId,
  featureFlagNotEnabled,
  generateId,
} from "pagopa-interop-models";
import request from "supertest";
import { describe, it, expect, vi, beforeEach } from "vitest";

import { appBasePath } from "../../../src/config/appBasePath.js";
import { api, services } from "../../vitest.api.setup.js";

describe("API GET /producers/eservices/{eserviceId}/descriptors/{descriptorId}/monitoring/archivingAgreements test", () => {
  const eserviceId = generateId<EServiceId>();
  const descriptorId = generateId<DescriptorId>();
  const mockArchivingAgreements: bffApi.ProducerEServiceMonitoringArchivingAgreements =
    {
      eservice: { id: eserviceId, name: "Anagrafe" },
      version: "2",
      otherVersions: [{ descriptorId: generateId(), version: "1" }],
      archivableOn: new Date().toJSON(),
      results: [
        {
          agreement: { id: generateId(), state: "SUSPENDED" },
          consumer: { id: generateId(), name: "Comune di Roma", kind: "PA" },
          submittedAt: new Date().toJSON(),
        },
      ],
      pagination: { offset: 0, limit: 10, totalCount: 1 },
    };

  beforeEach(() => {
    services.producerDashboardService.getProducerEServiceMonitoringArchivingAgreements =
      vi.fn().mockResolvedValue(mockArchivingAgreements);
  });

  const makeRequest = async (
    token: string,
    query: Record<string, unknown> = { offset: 0, limit: 10 },
    pathEServiceId: string = eserviceId,
    pathDescriptorId: string = descriptorId
  ) =>
    request(api)
      .get(
        `${appBasePath}/producers/eservices/${pathEServiceId}/descriptors/${pathDescriptorId}/monitoring/archivingAgreements`
      )
      .set("Authorization", `Bearer ${token}`)
      .set("X-Correlation-Id", generateId())
      .query(query)
      .send();

  it("Should return 200 for user with role Admin", async () => {
    const query = { offset: 0, limit: 10, q: "Roma", sortBy: "NAME_DESC" };
    const res = await makeRequest(generateToken(authRole.ADMIN_ROLE), query);
    expect(res.status).toBe(200);
    expect(res.body).toEqual(mockArchivingAgreements);
    expect(
      services.producerDashboardService
        .getProducerEServiceMonitoringArchivingAgreements
    ).toHaveBeenCalledWith(eserviceId, descriptorId, query, expect.anything());
  });

  it("Should return 501 if the feature flag is not enabled", async () => {
    services.producerDashboardService.getProducerEServiceMonitoringArchivingAgreements =
      vi
        .fn()
        .mockRejectedValue(
          featureFlagNotEnabled("featureFlagProducerDashboard")
        );
    const res = await makeRequest(generateToken(authRole.ADMIN_ROLE));
    expect(res.status).toBe(501);
  });

  it.each([
    [{}, eserviceId, descriptorId],
    [{ offset: 0 }, eserviceId, descriptorId],
    [{ limit: 10 }, eserviceId, descriptorId],
    [{ offset: -1, limit: 10 }, eserviceId, descriptorId],
    [{ offset: 0, limit: 0 }, eserviceId, descriptorId],
    [{ offset: 0, limit: 51 }, eserviceId, descriptorId],
    [{ offset: 0, limit: 10, sortBy: "INVALID" }, eserviceId, descriptorId],
    [{ offset: 0, limit: 10 }, "invalid", descriptorId],
    [{ offset: 0, limit: 10 }, eserviceId, "invalid"],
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
    }
  );
});
