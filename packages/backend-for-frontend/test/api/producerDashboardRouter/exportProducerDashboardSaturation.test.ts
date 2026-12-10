import { purposeApi } from "pagopa-interop-api-clients";
import { authRole } from "pagopa-interop-commons";
import { generateToken } from "pagopa-interop-commons-test";
import { featureFlagNotEnabled, generateId } from "pagopa-interop-models";
import request, { Test } from "supertest";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { appBasePath } from "../../../src/config/appBasePath.js";
import { api, clients } from "../../vitest.api.setup.js";

describe("GET /producers/dashboard/saturation/export", () => {
  const rows: purposeApi.ProducerDashboardSaturationItem[] = Array.from(
    { length: 51 },
    (_, index) => ({
      eservice: { id: generateId(), name: `E-service ${index}` },
      descriptorId: generateId(),
      version: "3",
      activePurposesCount: 12,
      approvedDailyCalls: 9500,
      dailyCallsTotal: 10000,
      percentage: 95,
      waitingForApprovalDailyCalls: 2000,
    })
  );
  const token = generateToken(authRole.ADMIN_ROLE);
  const mockGetSaturation =
    vi.fn<typeof clients.purposeProcessClient.getProducerDashboardSaturation>();
  const header =
    "ID e-service (eServiceId);Nome e-service (eServiceName);ID versione (descriptorId);Versione;Finalità;Percentuale soglia per fruitore;Chiamate approvate;Chiamate totali disponibili;Chiamate da approvare";

  const makeRequest = (query: Record<string, unknown> = {}): Test =>
    request(api)
      .get(`${appBasePath}/producers/dashboard/saturation/export`)
      .set("Authorization", `Bearer ${token}`)
      .set("X-Correlation-Id", generateId())
      .query(query);

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-11-23T13:25:00"));
    mockGetSaturation.mockReset();
    mockGetSaturation.mockImplementation(async ({ queries }) => ({
      summary: {
        overThreshold: 0,
        nearThreshold: rows.length,
        total: rows.length,
      },
      results: rows.slice(queries.offset, queries.offset + queries.limit),
      pagination: {
        offset: queries.offset,
        limit: queries.limit,
        totalCount: rows.length,
      },
    }));
    clients.purposeProcessClient.getProducerDashboardSaturation =
      mockGetSaturation;
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("exports all rows across pages with only the requested sorting", async () => {
    const res = await makeRequest({ q: "service", sortBy: "NAME_ASC" });

    expect(res.status).toBe(200);
    expect(res.headers["content-type"]).toBe("text/csv; charset=utf-8");
    expect(res.headers["content-disposition"]).toBe(
      "attachment; filename=PDND_erogazione_consumi-soglia-totale_2026-11-23_13-25.csv"
    );
    const lines = res.text.split("\r\n");
    expect(lines[0]).toBe(header);
    expect(lines.slice(1, -1)).toHaveLength(51);
    expect(lines[1]).toBe(
      `${rows[0]?.eservice.id};E-service 0;${rows[0]?.descriptorId};3;12;95;9500;10000;2000`
    );
    expect(lines[51]).toBe(
      `${rows[50]?.eservice.id};E-service 50;${rows[50]?.descriptorId};3;12;95;9500;10000;2000`
    );
    expect(res.text.startsWith("\uFEFF")).toBe(false);
    expect(mockGetSaturation).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({
        queries: { offset: 0, limit: 50, sortBy: "NAME_ASC" },
        headers: expect.objectContaining({ Authorization: `Bearer ${token}` }),
      })
    );
    expect(mockGetSaturation).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({
        queries: { offset: 50, limit: 50, sortBy: "NAME_ASC" },
      })
    );
  });

  it("returns only the header when the list is empty", async () => {
    mockGetSaturation.mockResolvedValue({
      summary: { overThreshold: 0, nearThreshold: 0, total: 0 },
      results: [],
      pagination: { offset: 0, limit: 50, totalCount: 0 },
    });

    const res = await makeRequest();

    expect(res.status).toBe(200);
    expect(res.text).toBe(`${header}\r\n`);
  });

  it("escapes delimiters, quotes and line breaks in e-service names", async () => {
    mockGetSaturation.mockResolvedValue({
      summary: { overThreshold: 0, nearThreshold: 1, total: 1 },
      results: [
        {
          eservice: {
            id: generateId(),
            name: 'Anagrafe; "comunale"\nAmbiente',
          },
          descriptorId: generateId(),
          version: "3",
          activePurposesCount: 12,
          approvedDailyCalls: 9500,
          dailyCallsTotal: 10000,
          percentage: 95,
          waitingForApprovalDailyCalls: 2000,
        },
      ],
      pagination: { offset: 0, limit: 50, totalCount: 1 },
    });

    const res = await makeRequest();

    expect(res.status).toBe(200);
    expect(res.text).toContain(';"Anagrafe; ""comunale""\nAmbiente";');
  });

  it.each(["=1+1", "+1+1", "-1+1", "@SUM(1)", "\t=1+1"])(
    "neutralizes spreadsheet formulas in e-service names: %s",
    async (name) => {
      mockGetSaturation.mockResolvedValue({
        summary: { overThreshold: 0, nearThreshold: 1, total: 1 },
        results: [
          {
            eservice: { id: generateId(), name },
            descriptorId: generateId(),
            version: "3",
            activePurposesCount: 12,
            approvedDailyCalls: 9500,
            dailyCallsTotal: 10000,
            percentage: 95,
            waitingForApprovalDailyCalls: 2000,
          },
        ],
        pagination: { offset: 0, limit: 50, totalCount: 1 },
      });

      const res = await makeRequest();

      expect(res.status).toBe(200);
      expect(res.text).toContain(`;'${name};`);
    }
  );

  it("fails instead of downloading a partial CSV when a later page fails", async () => {
    mockGetSaturation
      .mockResolvedValueOnce({
        summary: {
          overThreshold: 0,
          nearThreshold: rows.length,
          total: rows.length,
        },
        results: rows.slice(0, 50),
        pagination: { offset: 0, limit: 50, totalCount: rows.length },
      })
      .mockRejectedValueOnce(new Error("Purpose process unavailable"));
    const res = await makeRequest();
    expect(res.status).toBe(500);
    expect(res.headers["content-disposition"]).toBeUndefined();
  });

  it("preserves the feature flag error response", async () => {
    mockGetSaturation.mockRejectedValue(
      featureFlagNotEnabled("featureFlagProducerDashboard")
    );

    const res = await makeRequest();

    expect(res.status).toBe(501);
    expect(res.headers["content-disposition"]).toBeUndefined();
  });

  it("rejects invalid sorting before querying the process", async () => {
    const res = await makeRequest({ sortBy: "invalid" });

    expect(res.status).toBe(400);
    expect(mockGetSaturation).not.toHaveBeenCalled();
  });
});
