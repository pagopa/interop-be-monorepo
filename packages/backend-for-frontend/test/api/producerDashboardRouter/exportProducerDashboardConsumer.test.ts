import { catalogApi } from "pagopa-interop-api-clients";
import { authRole } from "pagopa-interop-commons";
import { generateToken } from "pagopa-interop-commons-test";
import { featureFlagNotEnabled, generateId } from "pagopa-interop-models";
import request, { Test } from "supertest";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { appBasePath } from "../../../src/config/appBasePath.js";
import { api, clients } from "../../vitest.api.setup.js";

describe("GET /producers/dashboard/consumers/{consumerId}/export", () => {
  const consumerId = generateId();
  const rows: catalogApi.ProducerDashboardConsumer["results"] = Array.from(
    { length: 51 },
    (_, index) => ({
      eservice: { id: generateId(), name: `E-service ${index}` },
      descriptorId: generateId(),
      version: "2",
      agreement: {
        id: generateId(),
        state: index % 2 === 0 ? "ACTIVE" : "SUSPENDED",
      },
      activePurposesCount: 4,
      approvedDailyCalls: 1200,
    })
  );
  const response: catalogApi.ProducerDashboardConsumer = {
    consumer: { id: consumerId, name: "Comune di Roma", kind: "PA" },
    eservicesCount: rows.length,
    results: rows,
    pagination: { offset: 0, limit: 50, totalCount: rows.length },
  };
  const token = generateToken(authRole.ADMIN_ROLE);
  const mockGetConsumer =
    vi.fn<typeof clients.catalogProcessClient.getProducerDashboardConsumer>();
  const header =
    "ID e-service (eServiceId);Nome e-service (eServiceName);ID versione (descriptorId);Versione;Finalità;Stato richiesta;Stima totale chiamate richieste";

  const makeRequest = (
    query: Record<string, unknown> = {},
    selectedConsumerId: string = consumerId
  ): Test =>
    request(api)
      .get(
        `${appBasePath}/producers/dashboard/consumers/${selectedConsumerId}/export`
      )
      .set("Authorization", `Bearer ${token}`)
      .set("X-Correlation-Id", generateId())
      .query(query);

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-11-23T13:25:00"));
    mockGetConsumer.mockReset();
    mockGetConsumer.mockImplementation(async ({ queries }) => ({
      ...response,
      results: rows.slice(queries.offset, queries.offset + queries.limit),
      pagination: {
        offset: queries.offset,
        limit: queries.limit,
        totalCount: rows.length,
      },
    }));
    clients.catalogProcessClient.getProducerDashboardConsumer = mockGetConsumer;
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("exports all e-services of the consumer with only the requested sorting", async () => {
    const res = await makeRequest({ q: "service", sortBy: "DAILY_CALLS_DESC" });

    expect(res.status).toBe(200);
    expect(res.headers["content-type"]).toBe("text/csv; charset=utf-8");
    expect(res.headers["content-disposition"]).toBe(
      'attachment; filename="PDND_erogazione_Comune di Roma_eservice-fruiti_2026-11-23_13-25.csv"'
    );
    const lines = res.text.split("\r\n");
    expect(lines[0]).toBe(header);
    expect(lines.slice(1, -1)).toHaveLength(51);
    expect(lines[1]).toBe(
      `${rows[0]?.eservice.id};E-service 0;${rows[0]?.descriptorId};2;4;Attiva;1200`
    );
    expect(lines[2]).toContain(";Sospesa;");
    expect(res.text.startsWith("\uFEFF")).toBe(false);
    expect(mockGetConsumer).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({
        params: { consumerId },
        queries: { offset: 0, limit: 50, sortBy: "DAILY_CALLS_DESC" },
        headers: expect.objectContaining({ Authorization: `Bearer ${token}` }),
      })
    );
    expect(mockGetConsumer).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({
        params: { consumerId },
        queries: { offset: 50, limit: 50, sortBy: "DAILY_CALLS_DESC" },
      })
    );
  });

  it("returns only the header when the consumer has no e-services", async () => {
    mockGetConsumer.mockResolvedValue({
      ...response,
      eservicesCount: 0,
      results: [],
      pagination: { offset: 0, limit: 50, totalCount: 0 },
    });

    const res = await makeRequest();

    expect(res.status).toBe(200);
    expect(res.text).toBe(`${header}\r\n`);
  });

  it("uses the consumer id in the filename when the consumer has no relationship with the producer", async () => {
    mockGetConsumer.mockResolvedValue({
      eservicesCount: 0,
      results: [],
      pagination: { offset: 0, limit: 50, totalCount: 0 },
    });

    const res = await makeRequest();

    expect(res.status).toBe(200);
    expect(res.headers["content-disposition"]).toBe(
      `attachment; filename=PDND_erogazione_${consumerId}_eservice-fruiti_2026-11-23_13-25.csv`
    );
    expect(res.text).toBe(`${header}\r\n`);
  });

  it("escapes CSV content and neutralizes formulas in e-service names", async () => {
    mockGetConsumer.mockResolvedValue({
      ...response,
      results: [
        {
          ...rows[0]!,
          eservice: { id: rows[0]!.eservice.id, name: '=1+1;"anagrafe"' },
        },
      ],
      pagination: { offset: 0, limit: 50, totalCount: 1 },
    });

    const res = await makeRequest();

    expect(res.status).toBe(200);
    expect(res.text).toContain(`;"'=1+1;""anagrafe""";`);
  });

  it("replaces path separators in the consumer name used in the filename", async () => {
    mockGetConsumer.mockResolvedValue({
      ...response,
      consumer: { id: consumerId, name: "../Ente\\Locale", kind: "PA" },
      results: [],
      pagination: { offset: 0, limit: 50, totalCount: 0 },
    });

    const res = await makeRequest();

    expect(res.headers["content-disposition"]).toBe(
      "attachment; filename=PDND_erogazione_.._Ente_Locale_eservice-fruiti_2026-11-23_13-25.csv"
    );
  });

  it("fails instead of downloading a partial CSV when a later page fails", async () => {
    mockGetConsumer
      .mockResolvedValueOnce({ ...response, results: rows.slice(0, 50) })
      .mockRejectedValueOnce(new Error("Catalog process unavailable"));

    const res = await makeRequest();

    expect(res.status).toBe(500);
    expect(res.headers["content-disposition"]).toBeUndefined();
  });

  it("preserves the feature flag error response", async () => {
    mockGetConsumer.mockRejectedValue(
      featureFlagNotEnabled("featureFlagProducerDashboard")
    );

    const res = await makeRequest();

    expect(res.status).toBe(501);
    expect(res.headers["content-disposition"]).toBeUndefined();
  });

  it.each([
    { query: { sortBy: "invalid" }, consumerId },
    { query: {}, consumerId: "invalid" },
  ])("rejects invalid input: %s", async (input) => {
    const res = await makeRequest(input.query, input.consumerId);

    expect(res.status).toBe(400);
    expect(mockGetConsumer).not.toHaveBeenCalled();
  });
});
