import { bffApi, catalogApi } from "pagopa-interop-api-clients";
import { getMockContext } from "pagopa-interop-commons-test";
import {
  DescriptorId,
  EServiceId,
  featureFlagNotEnabled,
  generateId,
} from "pagopa-interop-models";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { PagoPAInteropBeClients } from "../src/clients/clientsProvider.js";
import { config } from "../src/config/config.js";
import { producerDashboardServiceBuilder } from "../src/services/producerDashboardService.js";
import { BffAppContext } from "../src/utilities/context.js";

describe("getProducerEServiceMonitoringArchivingAgreements", () => {
  const eserviceId = generateId<EServiceId>();
  const descriptorId = generateId<DescriptorId>();
  const processResponse: catalogApi.ProducerEServiceMonitoringArchivingAgreements =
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
        {
          agreement: { id: generateId(), state: "SUSPENDED" },
          consumer: { id: generateId(), name: "Comune di Milano" },
          submittedAt: new Date().toJSON(),
        },
      ],
      pagination: { offset: 10, limit: 10, totalCount: 12 },
    };
  const mockGetProducerEServiceMonitoringArchivingAgreements = vi.fn();
  const service = producerDashboardServiceBuilder({
    catalogProcessClient: {
      getProducerEServiceMonitoringArchivingAgreements:
        mockGetProducerEServiceMonitoringArchivingAgreements,
    },
  } as unknown as PagoPAInteropBeClients);
  const ctx = getMockContext({}) as unknown as Parameters<
    typeof service.getProducerEServiceMonitoringArchivingAgreements
  >[3] &
    BffAppContext;

  beforeEach(() => {
    config.featureFlagProducerDashboard = true;
    mockGetProducerEServiceMonitoringArchivingAgreements.mockResolvedValue(
      processResponse
    );
  });

  afterEach(() => {
    config.featureFlagProducerDashboard = false;
    vi.clearAllMocks();
  });

  it("should pass the parameters unchanged and convert the response", async () => {
    const queries = {
      offset: 10,
      limit: 10,
      q: "comune",
      sortBy: "NAME_ASC" as bffApi.DateNameSortBy,
    };

    const result =
      await service.getProducerEServiceMonitoringArchivingAgreements(
        eserviceId,
        descriptorId,
        queries,
        ctx
      );

    expect(
      mockGetProducerEServiceMonitoringArchivingAgreements
    ).toHaveBeenCalledWith({
      params: { eserviceId, descriptorId },
      queries,
      headers: ctx.headers,
    });
    expect(result).toEqual(processResponse);
    expect(
      bffApi.ProducerEServiceMonitoringArchivingAgreements.parse(result)
    ).toEqual(processResponse);
  });

  it("should throw featureFlagNotEnabled when the feature flag is disabled", async () => {
    config.featureFlagProducerDashboard = false;

    await expect(
      service.getProducerEServiceMonitoringArchivingAgreements(
        eserviceId,
        descriptorId,
        { offset: 0, limit: 10 },
        ctx
      )
    ).rejects.toEqual(featureFlagNotEnabled("featureFlagProducerDashboard"));
    expect(
      mockGetProducerEServiceMonitoringArchivingAgreements
    ).not.toHaveBeenCalled();
  });
});
