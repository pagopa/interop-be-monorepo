import { purposeApi } from "pagopa-interop-api-clients";
import { authRole } from "pagopa-interop-commons";
import { generateToken } from "pagopa-interop-commons-test";
import { featureFlagNotEnabled, generateId } from "pagopa-interop-models";
import request, { Test } from "supertest";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { appBasePath } from "../../../src/config/appBasePath.js";
import { api, clients } from "../../vitest.api.setup.js";

describe("GET /producers/eservices/{eserviceId}/descriptors/{descriptorId}/monitoring/saturation/export", () => {
  const eserviceId = generateId();
  const descriptorId = generateId();
  const token = generateToken(authRole.ADMIN_ROLE);
  const rows: purposeApi.ProducerEServiceMonitoringSaturation["results"] =
    Array.from({ length: 51 }, (_, index) => ({
      consumer: { id: generateId(), name: `Comune ${index}`, kind: "PA" },
      activePurposesCount: 2,
      approvedDailyCalls: 900,
      dailyCallsPerConsumer: 1000,
      percentage: 90,
      waitingForApprovalDailyCalls: 500,
    }));
  const response: purposeApi.ProducerEServiceMonitoringSaturation = {
    eservice: { id: eserviceId, name: "Anagrafe" },
    version: "3",
    otherVersions: [],
    dailyCallsPerConsumer: 1000,
    dailyCallsTotal: 10000,
    customizedQuotaConsumers: 0,
    activeConsumers: rows.length,
    results: rows,
    pagination: { offset: 0, limit: 50, totalCount: rows.length },
  };
  const mockGetSaturation =
    vi.fn<
      typeof clients.purposeProcessClient.getProducerEServiceMonitoringSaturation
    >();
  const header =
    "ID fruitore (consumerId);Nome fruitore (consumerName);Finalità;Percentuale soglia per fruitore;Chiamate approvate;Chiamate totali disponibili;Chiamate da approvare";

  const makeRequest = (
    query: Record<string, unknown> = {},
    selectedEServiceId: string = eserviceId,
    selectedDescriptorId: string = descriptorId
  ): Test =>
    request(api)
      .get(
        `${appBasePath}/producers/eservices/${selectedEServiceId}/descriptors/${selectedDescriptorId}/monitoring/saturation/export`
      )
      .set("Authorization", `Bearer ${token}`)
      .set("X-Correlation-Id", generateId())
      .query(query);

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-11-23T13:25:00"));
    mockGetSaturation.mockReset();
    mockGetSaturation.mockImplementation(async ({ queries }) => ({
      ...response,
      results: rows.slice(queries.offset, queries.offset + queries.limit),
      pagination: {
        offset: queries.offset,
        limit: queries.limit,
        totalCount: rows.length,
      },
    }));
    clients.purposeProcessClient.getProducerEServiceMonitoringSaturation =
      mockGetSaturation;
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("exports all consumers of the selected descriptor with only the requested sorting", async () => {
    const res = await makeRequest({ q: "Comune", sortBy: "PERCENTAGE_ASC" });

    expect(res.status).toBe(200);
    expect(res.headers["content-type"]).toBe("text/csv; charset=utf-8");
    expect(res.headers["content-disposition"]).toBe(
      "attachment; filename=PDND_erogazione_Anagrafe_consumi-previsti-soglia-per-fruitore_2026-11-23_13-25.csv"
    );
    const lines = res.text.split("\r\n");
    expect(lines[0]).toBe(header);
    expect(lines.slice(1, -1)).toHaveLength(51);
    expect(lines[1]).toBe(`${rows[0]?.consumer.id};Comune 0;2;90;900;1000;500`);
    expect(lines[51]).toBe(
      `${rows[50]?.consumer.id};Comune 50;2;90;900;1000;500`
    );
    expect(res.text.startsWith("\uFEFF")).toBe(false);
    expect(mockGetSaturation).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({
        params: { eserviceId, descriptorId },
        queries: {
          offset: 0,
          limit: 50,
          sortBy: "PERCENTAGE_ASC",
        },
        headers: expect.objectContaining({ Authorization: `Bearer ${token}` }),
      })
    );
    expect(mockGetSaturation).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({
        params: { eserviceId, descriptorId },
        queries: {
          offset: 50,
          limit: 50,
          sortBy: "PERCENTAGE_ASC",
        },
      })
    );
  });

  it("returns only the header when the list is empty", async () => {
    mockGetSaturation.mockResolvedValue({
      ...response,
      activeConsumers: 0,
      results: [],
      pagination: { offset: 0, limit: 50, totalCount: 0 },
    });

    const res = await makeRequest();

    expect(res.status).toBe(200);
    expect(res.text).toBe(`${header}\r\n`);
  });

  it("escapes CSV content and neutralizes formulas in consumer names", async () => {
    mockGetSaturation.mockResolvedValue({
      ...response,
      results: [
        {
          consumer: {
            id: generateId(),
            name: '=1+1;"ente"\r\nSeconda',
            kind: "PA",
          },
          activePurposesCount: 2,
          approvedDailyCalls: 900,
          dailyCallsPerConsumer: 1000,
          percentage: 90,
          waitingForApprovalDailyCalls: 500,
        },
      ],
      pagination: { offset: 0, limit: 50, totalCount: 1 },
    });

    const res = await makeRequest();

    expect(res.status).toBe(200);
    expect(res.text).toContain(
      ';"\'=1+1;""ente""\r\nSeconda";2;90;900;1000;500'
    );
  });

  it("replaces path separators in the e-service name used in the filename", async () => {
    mockGetSaturation.mockResolvedValue({
      ...response,
      eservice: { id: eserviceId, name: "../Servizi\\ambiente" },
      results: [],
      pagination: { offset: 0, limit: 50, totalCount: 0 },
    });

    const res = await makeRequest();

    expect(res.status).toBe(200);
    expect(res.headers["content-disposition"]).toBe(
      "attachment; filename=PDND_erogazione_.._Servizi_ambiente_consumi-previsti-soglia-per-fruitore_2026-11-23_13-25.csv"
    );
  });

  it("fails instead of downloading a partial CSV when a later page fails", async () => {
    mockGetSaturation
      .mockResolvedValueOnce({ ...response, results: rows.slice(0, 50) })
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

  it.each([
    { query: { sortBy: "invalid" }, eserviceId, descriptorId },
    { query: {}, eserviceId: "invalid", descriptorId },
    { query: {}, eserviceId, descriptorId: "invalid" },
  ])("rejects invalid input: %s", async (input) => {
    const res = await makeRequest(
      input.query,
      input.eserviceId,
      input.descriptorId
    );

    expect(res.status).toBe(400);
    expect(mockGetSaturation).not.toHaveBeenCalled();
  });
});
