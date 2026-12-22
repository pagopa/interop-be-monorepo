import "../middlewareMocks.js";
import { catalogApi } from "pagopa-interop-api-clients";
import { authRole, PiiCategory } from "pagopa-interop-commons";
import {
  createUserPayload,
  signPayload,
  getMockDescriptor,
  getMockEService,
} from "pagopa-interop-commons-test";
import {
  descriptorState,
  generateId,
  InternalError,
} from "pagopa-interop-models";
import request from "supertest";
import {
  afterAll,
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";

import { createApp } from "../../src/app.js";
import { config } from "../../src/config/config.js";
import {
  addOneEService,
  catalogService,
  prevention,
  tokenGet,
  detectionTransport,
  readLastEserviceEvent,
  countEserviceEvents,
} from "../integrationUtils.js";

// Exercise the real logger rather than its NODE_ENV=test silent mode.
const { previousNodeEnv, logs } = vi.hoisted(() => {
  const previous = process.env.NODE_ENV;
  process.env.NODE_ENV = "development";
  return {
    previousNodeEnv: previous,
    logs: [
      vi.spyOn(console, "log"),
      vi.spyOn(console, "warn"),
      vi.spyOn(console, "error"),
    ],
  };
});
afterAll(() => {
  logs.forEach((log) => log.mockRestore());
  if (previousNodeEnv === undefined) delete process.env.NODE_ENV;
  else process.env.NODE_ENV = previousNodeEnv;
});

const api = await createApp(catalogService);

describe("PII rejection through real Catalog HTTP, service and event store", () => {
  const originalFlag = config.featureFlagPersonalDataPrevention;
  beforeEach(() => {
    config.featureFlagPersonalDataPrevention = true;
  });
  afterEach(() => {
    config.featureFlagPersonalDataPrevention = originalFlag;
  });

  it("persists an HTTP update when OFF without prevention, token or transport", async () => {
    config.featureFlagPersonalDataPrevention = false;
    const eservice = {
      ...getMockEService(),
      descriptors: [getMockDescriptor(descriptorState.published)],
    };
    await addOneEService(eservice);
    detectionTransport.mockResolvedValueOnce({
      results: [
        { fieldId: "description", detectedCategories: ["EMAIL_ADDRESS"] },
      ],
    });
    logs.forEach((log) => log.mockClear());
    const res = await request(api)
      .post(`/eservices/${eservice.id}/description/update`)
      .set(
        "Authorization",
        `Bearer ${signPayload({ ...createUserPayload(authRole.ADMIN_ROLE), organizationId: eservice.producerId })}`
      )
      .set("X-Correlation-Id", generateId())
      .send({ description: "OFF HTTP description" });
    expect(res.status).toBe(200);
    expect(catalogApi.EService.parse(res.body).description).toBe(
      "OFF HTTP description"
    );
    expect(await countEserviceEvents(eservice.id)).toBe(2);
    expect(await readLastEserviceEvent(eservice.id)).toMatchObject({
      version: "1",
      type: "EServiceDescriptionUpdated",
    });
    expect(prevention.assertAllowed).not.toHaveBeenCalled();
    expect(tokenGet).not.toHaveBeenCalled();
    expect(detectionTransport).not.toHaveBeenCalled();
    expect(JSON.stringify(logs.flatMap((log) => log.mock.calls))).not.toContain(
      "Personal data prevention unavailable; proceeding with the operation"
    );
  });

  it.each(["token", "transport"])(
    "continues after %s failure without exposing private diagnostics",
    async (source) => {
      const eservice = {
        ...getMockEService(),
        descriptors: [getMockDescriptor(descriptorState.published)],
      };
      await addOneEService(eservice);
      const privateCause = new Error("technical-private-sentinel");
      if (source === "token") tokenGet.mockRejectedValueOnce(privateCause);
      else detectionTransport.mockRejectedValueOnce(privateCause);
      logs.forEach((log) => log.mockClear());
      const res = await request(api)
        .post(`/eservices/${eservice.id}/description/update`)
        .set(
          "Authorization",
          `Bearer ${signPayload({ ...createUserPayload(authRole.ADMIN_ROLE), organizationId: eservice.producerId })}`
        )
        .set("X-Correlation-Id", generateId())
        .send({ description: "submitted-private-sentinel" });
      expect(res.status).toBe(200);
      expect(catalogApi.EService.parse(res.body).description).toBe(
        "submitted-private-sentinel"
      );
      expect(await countEserviceEvents(eservice.id)).toBe(2);
      expect(await readLastEserviceEvent(eservice.id)).toMatchObject({
        version: "1",
        type: "EServiceDescriptionUpdated",
      });
      const diagnostics = JSON.stringify(logs.flatMap((log) => log.mock.calls));
      expect(
        diagnostics.match(
          /Personal data prevention unavailable; proceeding with the operation/g
        )
      ).toHaveLength(1);
      for (const sentinel of [
        "technical-private-sentinel",
        "submitted-private-sentinel",
        "catalog-test-token",
        "detectedCategories",
      ]) {
        expect(diagnostics).not.toContain(sentinel);
      }
      expect(JSON.stringify(res.body)).not.toContain(
        "technical-private-sentinel"
      );
    }
  );
  it.each(["violations", "detectedCategories", "absent", "malformed"])(
    "keeps a known rejection blocking with %s metadata",
    async (property) => {
      const eservice = {
        ...getMockEService(),
        descriptors: [getMockDescriptor(descriptorState.published)],
      };
      await addOneEService(eservice);
      const error = new InternalError({
        code: "PERSONAL_DATA_REJECTED",
        detail: "raw-cause-sentinel",
      });
      const violation = { fieldId: "description" };
      if (property === "violations" || property === "detectedCategories") {
        Object.defineProperty(
          property === "violations" ? error : violation,
          property,
          {
            get: () => {
              throw new Error("getter-private-sentinel");
            },
          }
        );
      }
      if (property === "malformed")
        Object.assign(error, {
          violations: [{ fieldId: "description", detectedCategories: [] }],
        });
      if (property === "detectedCategories") {
        Object.assign(error, { violations: [violation] });
      }
      vi.mocked(prevention.assertAllowed).mockRejectedValueOnce(error);
      logs.forEach((log) => log.mockClear());
      try {
        const res = await request(api)
          .post(`/eservices/${eservice.id}/description/update`)
          .set(
            "Authorization",
            `Bearer ${signPayload({ ...createUserPayload(authRole.ADMIN_ROLE), organizationId: eservice.producerId })}`
          )
          .set("X-Correlation-Id", generateId())
          .send({ description: "submitted-private-sentinel" });
        expect(res.status).toBe(400);
        expect(catalogApi.Problem.parse(res.body).errors).toEqual([
          {
            code: "001-0079",
            detail: "The submitted text contains personal data",
          },
        ]);
        expect(await countEserviceEvents(eservice.id)).toBe(1);
        expect(await readLastEserviceEvent(eservice.id)).toMatchObject({
          version: "0",
          type: "EServiceAdded",
        });
        const diagnostics = JSON.stringify(
          logs.flatMap((log) => log.mock.calls)
        );
        expect(diagnostics).toContain(
          "The submitted text contains personal data"
        );
        for (const sentinel of [
          "getter-private-sentinel",
          "submitted-private-sentinel",
          "raw-cause-sentinel",
          "catalog-test-token",
          "detectedCategories",
          "EMAIL_ADDRESS",
        ]) {
          expect(diagnostics).not.toContain(sentinel);
          expect(JSON.stringify(res.body)).not.toContain(sentinel);
        }
      } finally {
        logs.forEach((log) => log.mockClear());
      }
    }
  );
  it.each([
    [
      "EMAIL_ADDRESS",
      "IT_FISCAL_CODE",
      "IT_VAT_CODE",
      "IT_IBAN_CODE",
      "CREDIT_CARD",
      "IT_PHONE_NUMBER",
      "IT_CIE",
      "IT_DRIVER_LICENSE",
    ],
  ] satisfies PiiCategory[][])(
    "preserves detected categories %j in the generated Problem without appending",
    async (...detectedCategories) => {
      const eservice = {
        ...getMockEService(),
        descriptors: [getMockDescriptor(descriptorState.published)],
      };
      await addOneEService(eservice);
      detectionTransport.mockResolvedValueOnce({
        results: [{ fieldId: "description", detectedCategories }],
      });
      logs.forEach((log) => log.mockClear());
      const res = await request(api)
        .post(`/eservices/${eservice.id}/description/update`)
        .set(
          "Authorization",
          `Bearer ${signPayload({ ...createUserPayload(authRole.ADMIN_ROLE), organizationId: eservice.producerId })}`
        )
        .set("X-Correlation-Id", generateId())
        .send({ description: "synthetic private input" });
      expect(res.status).toBe(400);
      const diagnostics = JSON.stringify(logs.flatMap((log) => log.mock.calls));
      expect(diagnostics).toContain(
        "The submitted text contains personal data"
      );
      for (const sentinel of [
        ...detectedCategories,
        "synthetic private input",
        "catalog-test-token",
        "fieldId",
        "detectedCategories",
      ]) {
        expect(diagnostics).not.toContain(sentinel);
      }
      expect(JSON.stringify(res.body)).not.toContain("synthetic private input");
      expect(catalogApi.Problem.parse(res.body).errors).toEqual([
        {
          code: "001-0079",
          detail: "The submitted text contains personal data",
          fieldId: "description",
          detectedCategories,
        },
      ]);
      expect(await countEserviceEvents(eservice.id)).toBe(1);
      expect(await readLastEserviceEvent(eservice.id)).toMatchObject({
        version: "0",
        type: "EServiceAdded",
      });
    }
  );

  it("keeps document names with personal data out of the response and the logs", async () => {
    const descriptor = getMockDescriptor(descriptorState.draft);
    const eservice = { ...getMockEService(), descriptors: [descriptor] };
    await addOneEService(eservice);
    detectionTransport.mockResolvedValueOnce({
      results: [
        { fieldId: "prettyName", detectedCategories: [] },
        { fieldId: "fileName", detectedCategories: ["EMAIL_ADDRESS"] },
      ],
    });
    logs.forEach((log) => log.mockClear());
    const res = await request(api)
      .post(`/eservices/${eservice.id}/descriptors/${descriptor.id}/documents`)
      .set(
        "Authorization",
        `Bearer ${signPayload({ ...createUserPayload(authRole.ADMIN_ROLE), organizationId: eservice.producerId })}`
      )
      .set("X-Correlation-Id", generateId())
      .send({
        documentId: generateId(),
        kind: "DOCUMENT",
        prettyName: "Manual for document-private-sentinel",
        filePath: "documents/document-private-sentinel.pdf",
        fileName: "document-private-sentinel.pdf",
        contentType: "application/pdf",
        checksum: "checksum",
        serverUrls: [],
      });
    expect(res.status).toBe(400);
    expect(catalogApi.Problem.parse(res.body).errors).toEqual([
      {
        code: "001-0079",
        detail: "The submitted text contains personal data",
        fieldId: "fileName",
        detectedCategories: ["EMAIL_ADDRESS"],
      },
    ]);
    expect(JSON.stringify(res.body)).not.toContain("document-private-sentinel");
    const diagnostics = JSON.stringify(logs.flatMap((log) => log.mock.calls));
    expect(diagnostics).toContain("The submitted text contains personal data");
    expect(diagnostics).not.toContain("document-private-sentinel");
    expect(await countEserviceEvents(eservice.id)).toBe(1);
    logs.forEach((log) => log.mockClear());
  });
});
