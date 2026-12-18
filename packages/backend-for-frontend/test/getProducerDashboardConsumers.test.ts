import { bffApi, purposeApi } from "pagopa-interop-api-clients";
import { getMockContext } from "pagopa-interop-commons-test";
import { generateId } from "pagopa-interop-models";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { PagoPAInteropBeClients } from "../src/clients/clientsProvider.js";
import { producerDashboardServiceBuilder } from "../src/services/producerDashboardService.js";
import { BffAppContext } from "../src/utilities/context.js";

describe("getProducerDashboardConsumers", () => {
  const processResponse: purposeApi.ProducerDashboardConsumers = {
    totalConsumers: 7,
    results: [
      {
        consumer: { id: generateId(), name: "Comune di Roma", kind: "PA" },
        eservicesCount: 3,
        activePurposesCount: 5,
      },
      {
        consumer: { id: generateId(), name: "Ente senza tipologia" },
        eservicesCount: 1,
        activePurposesCount: 0,
      },
    ],
    pagination: { offset: 5, limit: 5, totalCount: 7 },
  };
  const mockGetProducerDashboardConsumers = vi.fn();
  const service = producerDashboardServiceBuilder({
    purposeProcessClient: {
      getProducerDashboardConsumers: mockGetProducerDashboardConsumers,
    },
  } as unknown as PagoPAInteropBeClients);
  const ctx = getMockContext({}) as unknown as Parameters<
    typeof service.getProducerDashboardConsumers
  >[1] &
    BffAppContext;

  beforeEach(() => {
    mockGetProducerDashboardConsumers.mockResolvedValue(processResponse);
  });

  afterEach(() => {
    vi.clearAllMocks();
  });

  it("passes the query parameters unchanged and converts the response", async () => {
    const queries = {
      offset: 5,
      limit: 5,
      q: "Comune",
      sortBy: "ESERVICES_COUNT_DESC" as bffApi.ProducerConsumersSortBy,
    };

    const result = await service.getProducerDashboardConsumers(queries, ctx);

    expect(mockGetProducerDashboardConsumers).toHaveBeenCalledWith({
      queries,
      headers: ctx.headers,
    });
    expect(bffApi.ProducerDashboardConsumers.parse(result)).toEqual(
      processResponse
    );
  });

  it("converts the empty response", async () => {
    const emptyResponse: purposeApi.ProducerDashboardConsumers = {
      totalConsumers: 0,
      results: [],
      pagination: { offset: 0, limit: 10, totalCount: 0 },
    };
    mockGetProducerDashboardConsumers.mockResolvedValue(emptyResponse);

    const result = await service.getProducerDashboardConsumers(
      { offset: 0, limit: 10 },
      ctx
    );

    expect(result).toEqual(emptyResponse);
  });
});
