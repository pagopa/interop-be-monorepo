import { purposeApi } from "pagopa-interop-api-clients";
import { authRole } from "pagopa-interop-commons";
import { generateToken } from "pagopa-interop-commons-test";
import { generateId } from "pagopa-interop-models";
import request, { Test } from "supertest";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { appBasePath } from "../../../src/config/appBasePath.js";
import { api, clients } from "../../vitest.api.setup.js";

describe("GET /producers/eservices/{eserviceId}/descriptors/{descriptorId}/monitoring/consumers/{consumerId}/purposes/export", () => {
  const eserviceId = generateId();
  const descriptorId = generateId();
  const consumerId = generateId();
  const rows: purposeApi.ProducerEServiceMonitoringConsumerPurposesItem[] =
    Array.from({ length: 51 }, (_, index) => ({
      purposeId: generateId(),
      title: `Finalità ${index}`,
      dailyCalls: 1000 + index,
      state: index % 2 === 0 ? "ACTIVE" : "WAITING_FOR_APPROVAL",
      suspendedByConsumer: false,
      suspendedByProducer: false,
      submittedAt: "2025-03-10T23:30:00.000Z",
      hasPendingQuotaChange: index % 2 === 1,
    }));
  const token = generateToken(authRole.ADMIN_ROLE);
  const mockGetPurposes =
    vi.fn<
      typeof clients.purposeProcessClient.getProducerEServiceMonitoringConsumerPurposes
    >();
  const header =
    "ID finalità (purposeId);Nome finalità (purposeName);Stima chiamate;Stato finalità;Data ricezione richiesta";

  const makeRequest = (query: Record<string, unknown> = {}): Test =>
    request(api)
      .get(
        `${appBasePath}/producers/eservices/${eserviceId}/descriptors/${descriptorId}/monitoring/consumers/${consumerId}/purposes/export`
      )
      .set("Authorization", `Bearer ${token}`)
      .set("X-Correlation-Id", generateId())
      .query(query);

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-11-23T13:25:00"));
    mockGetPurposes.mockReset();
    mockGetPurposes.mockImplementation(async ({ queries }) => ({
      eservice: { id: eserviceId, name: "Anagrafe" },
      version: "3",
      consumer: { id: consumerId, name: "Comune di Roma", kind: "PA" },
      dailyCallsPerConsumer: 10000,
      approvedDailyCalls: 50000,
      percentage: 500,
      waitingForApprovalPurposes: 26,
      results: rows.slice(queries.offset, queries.offset + queries.limit),
      pagination: {
        offset: queries.offset,
        limit: queries.limit,
        totalCount: rows.length,
      },
    }));
    clients.purposeProcessClient.getProducerEServiceMonitoringConsumerPurposes =
      mockGetPurposes;
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("exports every purpose with the agreement submission date", async () => {
    const res = await makeRequest({
      q: "ignored",
      states: "ACTIVE",
      includeArchived: false,
      sortBy: "NAME_ASC",
    });

    expect(res.status).toBe(200);
    expect(res.headers["content-type"]).toBe("text/csv; charset=utf-8");
    expect(res.headers["content-disposition"]).toBe(
      'attachment; filename="PDND_erogazione_Anagrafe_v3_Comune di Roma_finalita_2026-11-23_13-25.csv"'
    );
    const lines = res.text.split("\r\n");
    expect(lines[0]).toBe(header);
    expect(lines.slice(1, -1)).toHaveLength(51);
    expect(lines[1]).toContain(
      `${rows[0]?.purposeId};Finalità 0;1000;Attivo;11/03/2025`
    );
    expect(mockGetPurposes).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({
        queries: {
          offset: 0,
          limit: 50,
          sortBy: "NAME_ASC",
          states: [],
          includeArchived: true,
        },
      })
    );
  });

  it("returns only the header when no purposes exist", async () => {
    mockGetPurposes.mockResolvedValue({
      eservice: { id: eserviceId, name: "Anagrafe" },
      version: "3",
      consumer: { id: consumerId, name: "Comune di Roma", kind: "PA" },
      dailyCallsPerConsumer: 10000,
      approvedDailyCalls: 0,
      percentage: 0,
      waitingForApprovalPurposes: 0,
      results: [],
      pagination: { offset: 0, limit: 50, totalCount: 0 },
    });

    const res = await makeRequest();

    expect(res.status).toBe(200);
    expect(res.text).toBe(`${header}\r\n`);
  });

  it("rejects invalid sort or path values", async () => {
    const res = await makeRequest({ sortBy: "invalid" });

    expect(res.status).toBe(400);
    expect(mockGetPurposes).not.toHaveBeenCalled();
  });
});
