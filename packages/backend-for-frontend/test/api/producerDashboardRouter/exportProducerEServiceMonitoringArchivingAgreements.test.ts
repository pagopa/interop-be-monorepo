import { catalogApi } from "pagopa-interop-api-clients";
import { authRole } from "pagopa-interop-commons";
import { generateToken } from "pagopa-interop-commons-test";
import { featureFlagNotEnabled, generateId } from "pagopa-interop-models";
import request, { Test } from "supertest";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { appBasePath } from "../../../src/config/appBasePath.js";
import { api, clients } from "../../vitest.api.setup.js";

describe("GET /producers/eservices/{eserviceId}/descriptors/{descriptorId}/monitoring/archivingAgreements/export", () => {
  const eserviceId = generateId();
  const descriptorId = generateId();
  const rows: catalogApi.ProducerEServiceMonitoringArchivingAgreements["results"] =
    Array.from({ length: 51 }, (_, index) => ({
      agreement: {
        id: generateId(),
        state: index % 2 === 0 ? "ACTIVE" : "SUSPENDED",
      },
      consumer: { id: generateId(), name: `Comune ${index}`, kind: "PA" },
      submittedAt: "2025-03-10T23:30:00.000Z",
    }));
  const response: catalogApi.ProducerEServiceMonitoringArchivingAgreements = {
    eservice: { id: eserviceId, name: "Anagrafe" },
    version: "2",
    otherVersions: [],
    archivableOn: "2028-12-31T00:00:00.000Z",
    results: rows,
    pagination: { offset: 0, limit: 50, totalCount: rows.length },
  };
  const token = generateToken(authRole.ADMIN_ROLE);
  const mockGetAgreements =
    vi.fn<
      typeof clients.catalogProcessClient.getProducerEServiceMonitoringArchivingAgreements
    >();
  const header =
    "Nome fruitore (consumerName);Stato richiesta;Data ricezione richiesta";

  const makeRequest = (
    query: Record<string, unknown> = {},
    selectedEServiceId: string = eserviceId,
    selectedDescriptorId: string = descriptorId
  ): Test =>
    request(api)
      .get(
        `${appBasePath}/producers/eservices/${selectedEServiceId}/descriptors/${selectedDescriptorId}/monitoring/archivingAgreements/export`
      )
      .set("Authorization", `Bearer ${token}`)
      .set("X-Correlation-Id", generateId())
      .query(query);

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-11-23T13:25:00"));
    mockGetAgreements.mockReset();
    mockGetAgreements.mockImplementation(async ({ queries }) => ({
      ...response,
      results: rows.slice(queries.offset, queries.offset + queries.limit),
      pagination: {
        offset: queries.offset,
        limit: queries.limit,
        totalCount: rows.length,
      },
    }));
    clients.catalogProcessClient.getProducerEServiceMonitoringArchivingAgreements =
      mockGetAgreements;
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("exports all consumers of the archiving version with only the requested sorting", async () => {
    const res = await makeRequest({ q: "Comune", sortBy: "NAME_DESC" });

    expect(res.status).toBe(200);
    expect(res.headers["content-type"]).toBe("text/csv; charset=utf-8");
    expect(res.headers["content-disposition"]).toBe(
      "attachment; filename=PDND_erogazione_Anagrafe_v2_fruitori-in-archiviazione_2026-11-23_13-25.csv"
    );
    const lines = res.text.split("\r\n");
    expect(lines[0]).toBe(header);
    expect(lines.slice(1, -1)).toHaveLength(51);
    // 2025-03-10T23:30Z is already 11 March in Rome
    expect(lines[1]).toBe("Comune 0;Attiva;11/03/2025");
    expect(lines[2]).toBe("Comune 1;Sospesa;11/03/2025");
    expect(res.text.startsWith("\uFEFF")).toBe(false);
    expect(mockGetAgreements).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({
        params: { eserviceId, descriptorId },
        queries: { offset: 0, limit: 50, sortBy: "NAME_DESC" },
        headers: expect.objectContaining({ Authorization: `Bearer ${token}` }),
      })
    );
    expect(mockGetAgreements).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({
        params: { eserviceId, descriptorId },
        queries: { offset: 50, limit: 50, sortBy: "NAME_DESC" },
      })
    );
  });

  it("returns only the header when the version has no consumers", async () => {
    mockGetAgreements.mockResolvedValue({
      ...response,
      results: [],
      pagination: { offset: 0, limit: 50, totalCount: 0 },
    });

    const res = await makeRequest();

    expect(res.status).toBe(200);
    expect(res.text).toBe(`${header}\r\n`);
  });

  it("escapes CSV content and neutralizes formulas in consumer names", async () => {
    mockGetAgreements.mockResolvedValue({
      ...response,
      results: [
        {
          ...rows[0]!,
          consumer: { id: generateId(), name: '@SUM(1);"ente"', kind: "PA" },
        },
      ],
      pagination: { offset: 0, limit: 50, totalCount: 1 },
    });

    const res = await makeRequest();

    expect(res.status).toBe(200);
    expect(res.text).toBe(
      `${header}\r\n"'@SUM(1);""ente""";Attiva;11/03/2025\r\n`
    );
  });

  it("replaces path separators in the e-service name used in the filename", async () => {
    mockGetAgreements.mockResolvedValue({
      ...response,
      eservice: { id: eserviceId, name: "../Servizi\\ambiente" },
      results: [],
      pagination: { offset: 0, limit: 50, totalCount: 0 },
    });

    const res = await makeRequest();

    expect(res.headers["content-disposition"]).toBe(
      "attachment; filename=PDND_erogazione_.._Servizi_ambiente_v2_fruitori-in-archiviazione_2026-11-23_13-25.csv"
    );
  });

  it("fails instead of downloading a partial CSV when a later page fails", async () => {
    mockGetAgreements
      .mockResolvedValueOnce({ ...response, results: rows.slice(0, 50) })
      .mockRejectedValueOnce(new Error("Catalog process unavailable"));

    const res = await makeRequest();

    expect(res.status).toBe(500);
    expect(res.headers["content-disposition"]).toBeUndefined();
  });

  it("preserves the feature flag error response", async () => {
    mockGetAgreements.mockRejectedValue(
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
    expect(mockGetAgreements).not.toHaveBeenCalled();
  });
});
