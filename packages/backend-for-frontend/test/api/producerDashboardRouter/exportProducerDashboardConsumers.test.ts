import { purposeApi } from "pagopa-interop-api-clients";
import { authRole } from "pagopa-interop-commons";
import { generateToken } from "pagopa-interop-commons-test";
import { featureFlagNotEnabled, generateId } from "pagopa-interop-models";
import request, { Test } from "supertest";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { appBasePath } from "../../../src/config/appBasePath.js";
import { api, clients } from "../../vitest.api.setup.js";

describe("GET /producers/dashboard/consumers/export", () => {
  const rows: purposeApi.ProducerDashboardConsumerItem[] = Array.from(
    { length: 51 },
    (_, index) => ({
      consumer: { id: generateId(), name: `Comune ${index}`, kind: "PA" },
      eservicesCount: 3,
      activePurposesCount: 5,
    })
  );
  const token = generateToken(authRole.ADMIN_ROLE);
  const mockGetConsumers =
    vi.fn<typeof clients.purposeProcessClient.getProducerDashboardConsumers>();
  const header = "Nome fruitore (consumerName);E-service fruiti;Finalità";

  const makeRequest = (query: Record<string, unknown> = {}): Test =>
    request(api)
      .get(`${appBasePath}/producers/dashboard/consumers/export`)
      .set("Authorization", `Bearer ${token}`)
      .set("X-Correlation-Id", generateId())
      .query(query);

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-11-23T13:25:00"));
    mockGetConsumers.mockReset();
    mockGetConsumers.mockImplementation(async ({ queries }) => ({
      totalConsumers: rows.length,
      results: rows.slice(queries.offset, queries.offset + queries.limit),
      pagination: {
        offset: queries.offset,
        limit: queries.limit,
        totalCount: rows.length,
      },
    }));
    clients.purposeProcessClient.getProducerDashboardConsumers =
      mockGetConsumers;
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("exports all consumers across pages with only the requested sorting", async () => {
    const res = await makeRequest({
      q: "Comune",
      sortBy: "ESERVICES_COUNT_ASC",
    });

    expect(res.status).toBe(200);
    expect(res.headers["content-type"]).toBe("text/csv; charset=utf-8");
    expect(res.headers["content-disposition"]).toBe(
      "attachment; filename=PDND_erogazione_fruitori_2026-11-23_13-25.csv"
    );
    const lines = res.text.split("\r\n");
    expect(lines[0]).toBe(header);
    expect(lines.slice(1, -1)).toHaveLength(51);
    expect(lines[1]).toBe("Comune 0;3;5");
    expect(lines[51]).toBe("Comune 50;3;5");
    expect(res.text.startsWith("\uFEFF")).toBe(false);
    expect(mockGetConsumers).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({
        queries: { offset: 0, limit: 50, sortBy: "ESERVICES_COUNT_ASC" },
        headers: expect.objectContaining({ Authorization: `Bearer ${token}` }),
      })
    );
    expect(mockGetConsumers).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({
        queries: { offset: 50, limit: 50, sortBy: "ESERVICES_COUNT_ASC" },
      })
    );
  });

  it("returns only the header when there are no consumers", async () => {
    mockGetConsumers.mockResolvedValue({
      totalConsumers: 0,
      results: [],
      pagination: { offset: 0, limit: 50, totalCount: 0 },
    });

    const res = await makeRequest();

    expect(res.status).toBe(200);
    expect(res.text).toBe(`${header}\r\n`);
  });

  it("escapes CSV content and neutralizes formulas in consumer names", async () => {
    mockGetConsumers.mockResolvedValue({
      totalConsumers: 1,
      results: [
        {
          consumer: {
            id: generateId(),
            name: '=1+1;"ente"\nSeconda',
            kind: "PA",
          },
          eservicesCount: 3,
          activePurposesCount: 5,
        },
      ],
      pagination: { offset: 0, limit: 50, totalCount: 1 },
    });

    const res = await makeRequest();

    expect(res.status).toBe(200);
    expect(res.text).toBe(`${header}\r\n"'=1+1;""ente""\nSeconda";3;5\r\n`);
  });

  it("fails instead of downloading a partial CSV when a later page fails", async () => {
    mockGetConsumers
      .mockResolvedValueOnce({
        totalConsumers: rows.length,
        results: rows.slice(0, 50),
        pagination: { offset: 0, limit: 50, totalCount: rows.length },
      })
      .mockRejectedValueOnce(new Error("Purpose process unavailable"));

    const res = await makeRequest();

    expect(res.status).toBe(500);
    expect(res.headers["content-disposition"]).toBeUndefined();
  });

  it("preserves the feature flag error response", async () => {
    mockGetConsumers.mockRejectedValue(
      featureFlagNotEnabled("featureFlagProducerDashboard")
    );

    const res = await makeRequest();

    expect(res.status).toBe(501);
    expect(res.headers["content-disposition"]).toBeUndefined();
  });

  it("rejects invalid sorting before querying the process", async () => {
    const res = await makeRequest({ sortBy: "invalid" });

    expect(res.status).toBe(400);
    expect(mockGetConsumers).not.toHaveBeenCalled();
  });
});
