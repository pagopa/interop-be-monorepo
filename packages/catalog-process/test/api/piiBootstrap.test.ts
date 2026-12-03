import { once } from "node:events";
import { createServer } from "node:http";
import { AddressInfo } from "node:net";
import {
  getMockAuthData,
  getMockContext,
  getMockDescriptor,
  getMockEService,
} from "pagopa-interop-commons-test";
import { descriptorState } from "pagopa-interop-models";
import { expect, it, vi } from "vitest";

import type { CatalogService } from "../../src/services/catalogService.js";

it.each([
  "clean",
  "detected",
  "http-503",
  "invalid-response",
  "connection-reset",
  "token-failure",
  "disabled",
  "default-disabled",
])("bootstrap preserves prevention policy with %s", async (outcome) => {
  const disabled = outcome === "disabled" || outcome === "default-disabled";
  vi.stubEnv(
    "FEATURE_FLAG_PERSONAL_DATA_PREVENTION",
    outcome === "default-disabled" ? undefined : disabled ? "false" : "true"
  );
  const received: Array<{
    url: string | undefined;
    body: string;
    authorization: string | undefined;
    cid: string | undefined;
  }> = [];
  const server = createServer(async (req, res) => {
    let body = "";
    for await (const chunk of req) {
      body += chunk;
    }
    received.push({
      url: req.url,
      body,
      authorization: req.headers.authorization,
      cid: req.headers["x-correlation-id"] as string,
    });
    if (outcome === "connection-reset") {
      req.socket.destroy();
      return;
    }
    res.setHeader("Content-Type", "application/json");
    if (outcome === "http-503") {
      res.statusCode = 503;
      res.end(JSON.stringify({ detail: "sensitive-marker" }));
      return;
    }
    res.end(
      JSON.stringify(
        outcome === "invalid-response"
          ? { unexpected: "sensitive-marker" }
          : {
              results: [
                {
                  fieldId: "description",
                  detectedCategories:
                    outcome === "detected" || disabled ? ["EMAIL_ADDRESS"] : [],
                },
              ],
            }
      )
    );
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const eservice = {
    ...getMockEService(),
    descriptors: [getMockDescriptor(descriptorState.published)],
  };
  const createEvent = vi.fn().mockResolvedValue({ newVersion: 1 });
  let service: CatalogService | undefined;
  const sign = vi
    .fn()
    .mockResolvedValue({ Signature: new Uint8Array([1, 2, 3]) });
  if (outcome === "token-failure") {
    sign.mockRejectedValue(new Error("sensitive-marker"));
  }
  vi.stubEnv(
    "PII_VALIDATOR_URL",
    `http://127.0.0.1:${(server.address() as AddressInfo).port}`
  );
  vi.doMock("pagopa-interop-commons", async () => {
    const actual = await vi.importActual<
      typeof import("pagopa-interop-commons")
    >("pagopa-interop-commons");
    class TestInteropTokenGenerator extends actual.InteropTokenGenerator {
      constructor(
        config: ConstructorParameters<typeof actual.InteropTokenGenerator>[0]
      ) {
        super(config, { send: sign } as unknown as NonNullable<
          ConstructorParameters<typeof actual.InteropTokenGenerator>[1]
        >);
      }
    }
    return {
      ...actual,
      InteropTokenGenerator: TestInteropTokenGenerator,
      initDB: vi.fn(),
      initFileManager: vi.fn(),
      startServer: vi.fn(),
      eventRepository: () => ({ createEvent }),
    };
  });
  vi.doMock("pagopa-interop-readmodel", () => ({
    makeDrizzleConnection: vi.fn(),
    catalogReadModelServiceBuilder: vi.fn(),
    tenantReadModelServiceBuilder: vi.fn(),
    eserviceTemplateReadModelServiceBuilder: vi.fn(),
  }));
  vi.doMock("drizzle-orm/node-postgres", () => ({ drizzle: vi.fn() }));
  vi.doMock("pg", () => ({
    default: {
      Pool: vi.fn(function Pool(): Record<string, never> {
        return {};
      }),
    },
  }));
  vi.doMock("../../src/services/readModelServiceSQL.js", () => ({
    readModelServiceBuilderSQL: () => ({
      getEServiceById: vi
        .fn()
        .mockResolvedValue({ data: eservice, metadata: { version: 0 } }),
      getLatestDelegation: vi.fn().mockResolvedValue(undefined),
    }),
  }));
  vi.doMock("../../src/app.js", () => ({
    createApp: async (value: CatalogService) => {
      service = value;
      return {};
    },
  }));
  try {
    vi.resetModules();
    await import("../../src/index.js");
    expect(sign).not.toHaveBeenCalled();
    const ctx = getMockContext({
      authData: getMockAuthData(eservice.producerId),
    });
    const logs = ["info", "error", "warn", "debug"].map((level) =>
      vi.spyOn(ctx.logger, level as "info" | "error" | "warn" | "debug")
    );
    try {
      const update = service!.updateEServiceDescription(
        eservice.id,
        "Original description",
        ctx
      );
      if (outcome === "detected") {
        await expect(update).rejects.toMatchObject({
          code: "personalDataRejected",
        });
        expect(createEvent).not.toHaveBeenCalled();
      } else {
        await expect(update).resolves.toMatchObject({
          metadata: { version: 1 },
        });
        expect(createEvent).toHaveBeenCalledOnce();
        expect(createEvent).toHaveBeenCalledWith(
          expect.objectContaining({
            event: expect.objectContaining({
              type: "EServiceDescriptionUpdated",
              data: expect.objectContaining({
                eservice: expect.objectContaining({
                  description: "Original description",
                }),
              }),
            }),
          })
        );
      }
      if (disabled || outcome === "clean" || outcome === "detected") {
        expect(ctx.logger.warn).not.toHaveBeenCalled();
      } else {
        expect(ctx.logger.warn).toHaveBeenCalledExactlyOnceWith(
          "Personal data prevention unavailable; proceeding with the operation"
        );
      }
      const diagnostics = JSON.stringify(logs.flatMap((log) => log.mock.calls));
      expect(diagnostics).not.toContain("Original description");
      expect(diagnostics).not.toContain("sensitive-marker");
      expect(diagnostics).not.toContain("Bearer");
    } finally {
      logs.forEach((log) => log.mockRestore());
    }
    if (disabled) expect(sign).not.toHaveBeenCalled();
    else expect(sign).toHaveBeenCalledOnce();
    expect(received).toEqual(
      disabled || outcome === "token-failure"
        ? []
        : [
            {
              url: "/detect",
              body: JSON.stringify({
                fields: [
                  { fieldId: "description", text: "Original description" },
                ],
              }),
              authorization: expect.stringMatching(
                /^Bearer [\w-]+\.[\w-]+\.AQID$/
              ),
              cid: ctx.correlationId,
            },
          ]
    );
  } finally {
    vi.unstubAllEnvs();
    for (const name of [
      "pagopa-interop-commons",
      "pagopa-interop-readmodel",
      "drizzle-orm/node-postgres",
      "pg",
      "../../src/services/readModelServiceSQL.js",
      "../../src/app.js",
    ]) {
      vi.doUnmock(name);
    }
    vi.resetModules();
    await new Promise<void>((resolve, reject) =>
      server.close((error) => (error ? reject(error) : resolve()))
    );
  }
});
