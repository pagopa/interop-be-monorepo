import { catalogApi, purposeApi } from "pagopa-interop-api-clients";
import { getMockContext } from "pagopa-interop-commons-test";
import { featureFlagNotEnabled, generateId } from "pagopa-interop-models";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { PagoPAInteropBeClients } from "../src/clients/clientsProvider.js";
import { config } from "../src/config/config.js";
import { producerDashboardServiceBuilder } from "../src/services/producerDashboardService.js";
import { BffAppContext } from "../src/utilities/context.js";

describe("getProducerEServiceMonitoring", () => {
  const eserviceId = generateId();
  const descriptorId = generateId();
  const purposesResponse: purposeApi.ProducerEServiceMonitoringPurposes = {
    approvedDailyCalls: 9000,
    dailyCallsTotal: 10000,
    percentage: 90,
    waitingForApprovalNewPurposes: 2,
    waitingForApprovalQuotaChanges: 1,
  };
  const agreementsResponse: catalogApi.ProducerEServiceMonitoringAgreements = {
    consumersByVersion: {
      total: 12,
      versions: [
        { descriptorId, version: "4", consumersCount: 6 },
        { descriptorId: generateId(), version: "3", consumersCount: 3 },
        { descriptorId: generateId(), version: "2", consumersCount: 2 },
      ],
      olderVersionsConsumersCount: 1,
      medianUpgradeDays: 15,
    },
    consumersByKind: { total: 12, pa: 7, gspScp: 3, private: 2 },
    pendingAgreements: 4,
  };
  const mockGetProducerEServiceMonitoringPurposes = vi.fn();
  const mockGetProducerEServiceMonitoringAgreements = vi.fn();
  const service = producerDashboardServiceBuilder({
    purposeProcessClient: {
      getProducerEServiceMonitoringPurposes:
        mockGetProducerEServiceMonitoringPurposes,
    },
    catalogProcessClient: {
      getProducerEServiceMonitoringAgreements:
        mockGetProducerEServiceMonitoringAgreements,
    },
  } as unknown as PagoPAInteropBeClients);
  const ctx = getMockContext({}) as unknown as Parameters<
    typeof service.getProducerEServiceMonitoring
  >[2] &
    BffAppContext;

  beforeEach(() => {
    config.featureFlagProducerDashboard = true;
    mockGetProducerEServiceMonitoringPurposes.mockResolvedValue(
      purposesResponse
    );
    mockGetProducerEServiceMonitoringAgreements.mockResolvedValue(
      agreementsResponse
    );
  });

  afterEach(() => {
    config.featureFlagProducerDashboard = false;
    vi.clearAllMocks();
  });

  it("should call both processes with the right parameters and compose the response", async () => {
    const result = await service.getProducerEServiceMonitoring(
      eserviceId,
      descriptorId,
      ctx
    );

    expect(mockGetProducerEServiceMonitoringPurposes).toHaveBeenCalledWith({
      params: { eserviceId, descriptorId },
      headers: ctx.headers,
    });
    expect(mockGetProducerEServiceMonitoringAgreements).toHaveBeenCalledWith({
      params: { eserviceId },
      headers: ctx.headers,
    });
    expect(result).toEqual({ ...purposesResponse, ...agreementsResponse });
  });

  it("should compose a response without the optional version fields", async () => {
    const agreementsWithoutOptionals: catalogApi.ProducerEServiceMonitoringAgreements =
      {
        consumersByVersion: {
          total: 1,
          versions: [{ descriptorId, version: "1", consumersCount: 1 }],
        },
        consumersByKind: { total: 1, pa: 1, gspScp: 0, private: 0 },
        pendingAgreements: 0,
      };
    mockGetProducerEServiceMonitoringAgreements.mockResolvedValue(
      agreementsWithoutOptionals
    );

    const result = await service.getProducerEServiceMonitoring(
      eserviceId,
      descriptorId,
      ctx
    );

    expect(result).toEqual({
      ...purposesResponse,
      ...agreementsWithoutOptionals,
    });
    expect(
      result.consumersByVersion.olderVersionsConsumersCount
    ).toBeUndefined();
    expect(result.consumersByVersion.medianUpgradeDays).toBeUndefined();
  });

  it("should propagate the error if the purpose process fails", async () => {
    const error = new Error("purpose process error");
    mockGetProducerEServiceMonitoringPurposes.mockRejectedValue(error);

    await expect(
      service.getProducerEServiceMonitoring(eserviceId, descriptorId, ctx)
    ).rejects.toThrow(error);
  });

  it("should propagate the error if the catalog process fails", async () => {
    const error = new Error("catalog process error");
    mockGetProducerEServiceMonitoringAgreements.mockRejectedValue(error);

    await expect(
      service.getProducerEServiceMonitoring(eserviceId, descriptorId, ctx)
    ).rejects.toThrow(error);
  });

  it("should throw featureFlagNotEnabled when the feature flag is disabled", async () => {
    config.featureFlagProducerDashboard = false;

    await expect(
      service.getProducerEServiceMonitoring(eserviceId, descriptorId, ctx)
    ).rejects.toThrow(featureFlagNotEnabled("featureFlagProducerDashboard"));
    expect(mockGetProducerEServiceMonitoringPurposes).not.toHaveBeenCalled();
    expect(mockGetProducerEServiceMonitoringAgreements).not.toHaveBeenCalled();
  });
});
