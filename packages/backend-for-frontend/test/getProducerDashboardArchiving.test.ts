import { catalogApi } from "pagopa-interop-api-clients";
import { getMockContext } from "pagopa-interop-commons-test";
import { generateId } from "pagopa-interop-models";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { PagoPAInteropBeClients } from "../src/clients/clientsProvider.js";
import { producerDashboardServiceBuilder } from "../src/services/producerDashboardService.js";
import { BffAppContext } from "../src/utilities/context.js";

describe("getProducerDashboardArchiving", () => {
  const processResponse: catalogApi.MonitoringArchiving = {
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
    pagination: { offset: 5, limit: 5, totalCount: 7 },
  };
  const mockGetProducerDashboardArchiving = vi.fn();
  const service = producerDashboardServiceBuilder({
    catalogProcessClient: {
      getProducerDashboardArchiving: mockGetProducerDashboardArchiving,
    },
  } as unknown as PagoPAInteropBeClients);
  const ctx = getMockContext({}) as unknown as Parameters<
    typeof service.getProducerDashboardArchiving
  >[1] &
    BffAppContext;

  beforeEach(() => {
    mockGetProducerDashboardArchiving.mockResolvedValue(processResponse);
  });

  afterEach(() => {
    vi.clearAllMocks();
  });

  it("should pass the parameters unchanged and convert the response", async () => {
    const queries = { offset: 5, limit: 5 };

    const result = await service.getProducerDashboardArchiving(queries, ctx);

    expect(mockGetProducerDashboardArchiving).toHaveBeenCalledWith({
      queries,
      headers: ctx.headers,
    });
    expect(result).toEqual(processResponse);
  });
});
