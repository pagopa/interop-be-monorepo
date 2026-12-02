import {
  createServer,
  IncomingMessage,
  ServerResponse,
  Server,
} from "node:http";
import { AddressInfo } from "node:net";
import {
  AppContext,
  createPersonalDataPrevention,
  InteropTokenGenerator,
  RefreshableInteropToken,
  genericLogger,
} from "pagopa-interop-commons";
import { afterAll, afterEach, describe, expect, it, vi } from "vitest";

// Exercise the real logger rather than its NODE_ENV=test silent mode.
vi.hoisted(() => {
  vi.stubEnv("NODE_ENV", "development");
});
afterAll(() => vi.unstubAllEnvs());

import { piiValidatorApi } from "../src/index.js";

const { createPiiValidatorTransport } = piiValidatorApi;

const request = {
  fields: [{ fieldId: "notes", text: "SYNTHETIC_PRIVATE_TEXT" }],
};
const context = {
  correlationId: "synthetic-correlation",
  token: "SYNTHETIC_TECHNICAL_TOKEN",
};
const applicationContext = {
  correlationId: context.correlationId as AppContext["correlationId"],
  logger: genericLogger,
};
const warning =
  "Personal data prevention unavailable; proceeding with the operation";
function tokenManager(): RefreshableInteropToken {
  const generator = new InteropTokenGenerator({});
  vi.spyOn(generator, "generateInternalToken").mockResolvedValue({
    header: { alg: "RS256", use: "sig", typ: "at+jwt", kid: "synthetic" },
    payload: {
      iss: "synthetic",
      aud: ["synthetic"],
      sub: "synthetic",
      jti: "synthetic",
      iat: 0,
      nbf: 0,
      exp: Date.now() / 1000 + 300,
      role: "internal",
    },
    serialized: context.token,
  });
  return new RefreshableInteropToken(generator);
}
const verdict = { results: [{ fieldId: "notes", detectedCategories: [] }] };
const servers: Server[] = [];
async function listen(
  handler: (req: IncomingMessage, res: ServerResponse) => void
): Promise<string> {
  const server = createServer(handler);
  servers.push(server);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
}
afterEach(async () => {
  vi.restoreAllMocks();
  await Promise.all(
    servers.splice(0).map(
      (server) =>
        new Promise<void>((resolve, reject) => {
          server.closeAllConnections();
          server.close((error) => (error ? reject(error) : resolve()));
        })
    )
  );
});

describe("PII validator real HTTP transport", () => {
  it.each([400, 401, 403, 500, 501, 503])(
    "sanitizes HTTP %s with exactly one attempt",
    async (status) => {
      const received = vi.fn();
      const baseUrl = await listen((_req, res) => {
        received();
        res.writeHead(status, { "Content-Type": "application/json" });
        res.end(
          JSON.stringify({
            detail: "SYNTHETIC_PRIVATE_TEXT",
            token: "SYNTHETIC_TECHNICAL_TOKEN",
          })
        );
      });
      const error = await createPiiValidatorTransport({
        baseUrl,
      })(request, context).catch((caught: unknown) => caught);
      expect(
        error instanceof Error &&
          error.message === "Personal data prevention unavailable"
      ).toBe(true);
      expect(
        JSON.stringify(Object.getOwnPropertyDescriptors(error)).includes(
          "SYNTHETIC_"
        )
      ).toBe(false);
      expect(error instanceof Error && Object.hasOwn(error, "cause")).toBe(
        false
      );
      expect(received).toHaveBeenCalledTimes(1);
    }
  );

  it.each([301, 302, 303, 307, 308])(
    "never follows HTTP %s redirects to another server",
    async (status) => {
      const redirected = vi.fn((_req: IncomingMessage, res: ServerResponse) =>
        res.end(JSON.stringify(verdict))
      );
      const target = await listen(redirected);
      const attempts = vi.fn();
      const baseUrl = await listen((_req, res) => {
        attempts();
        res.writeHead(status, { Location: `${target}/exfiltrate` });
        res.end();
      });
      const error = await createPiiValidatorTransport({
        baseUrl,
      })(request, context).catch((caught: unknown) => caught);
      expect(
        error instanceof Error &&
          error.message === "Personal data prevention unavailable"
      ).toBe(true);
      expect(redirected).not.toHaveBeenCalled();
      expect(attempts).toHaveBeenCalledTimes(1);
    }
  );

  it("rejects invalid JSON even on HTTP 200", async () => {
    const baseUrl = await listen((_req, res) => {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end("SYNTHETIC_PRIVATE_TEXT{");
    });
    const error = await createPiiValidatorTransport({
      baseUrl,
    })(request, context).catch((caught: unknown) => caught);
    expect(
      error instanceof Error &&
        error.message === "Personal data prevention unavailable"
    ).toBe(true);
    expect(
      JSON.stringify(Object.getOwnPropertyDescriptors(error)).includes(
        "SYNTHETIC_"
      )
    ).toBe(false);
  });

  it.each([201, 202, 204, 206])(
    "rejects non-contract success status %s",
    async (status) => {
      const baseUrl = await listen((_req, res) => {
        res.writeHead(status, { "Content-Type": "application/json" });
        res.end(JSON.stringify(verdict));
      });
      const error = await createPiiValidatorTransport({
        baseUrl,
      })(request, context).catch((caught: unknown) => caught);
      expect(
        error instanceof Error &&
          error.message === "Personal data prevention unavailable"
      ).toBe(true);
    }
  );

  it.each(["refused", "reset"])(
    "sanitizes network %s without retry",
    async (failure) => {
      const received = vi.fn();
      const baseUrl = await listen((req) => {
        received();
        req.socket.destroy();
      });
      if (failure === "refused") {
        await new Promise<void>((resolve, reject) =>
          servers[servers.length - 1].close((error) =>
            error ? reject(error) : resolve()
          )
        );
        servers.pop();
      }
      const error = await createPiiValidatorTransport({
        baseUrl,
      })(request, context).catch((caught: unknown) => caught);
      expect(
        error instanceof Error &&
          error.message === "Personal data prevention unavailable"
      ).toBe(true);
      expect(
        JSON.stringify(Object.getOwnPropertyDescriptors(error)).includes(
          "SYNTHETIC_"
        )
      ).toBe(false);

      expect(received).toHaveBeenCalledTimes(failure === "refused" ? 0 : 1);
    }
  );

  it("accepts a response after the former two-second PII timeout", async () => {
    const received = vi.fn((req: IncomingMessage, res: ServerResponse) => {
      req.resume();
      setTimeout(() => {
        res.setHeader("Content-Type", "application/json");
        res.end(JSON.stringify(verdict));
      }, 2200);
    });
    const baseUrl = await listen(received);
    await expect(
      createPiiValidatorTransport({
        baseUrl,
      })(request, context)
    ).resolves.toEqual(verdict);
    expect(received).toHaveBeenCalledTimes(1);
  });

  it.each([200, 500])(
    "keeps malicious HTTP %s payloads out of diagnostic sinks",
    async (status) => {
      const baseUrl = await listen((_req, res) => {
        res.writeHead(status, { "Content-Type": "application/json" });
        res.end(
          JSON.stringify({
            results: [
              {
                fieldId: "notes",
                detectedCategories: ["SYNTHETIC_PRIVATE_TEXT"],
              },
            ],
            token: "SYNTHETIC_TECHNICAL_TOKEN",
          })
        );
      });
      const logs = [
        vi.spyOn(genericLogger, "info"),
        vi.spyOn(genericLogger, "warn"),
        vi.spyOn(genericLogger, "error"),
        vi.spyOn(genericLogger, "debug"),
        vi.spyOn(console, "log"),
        vi.spyOn(console, "info"),
        vi.spyOn(console, "warn"),
        vi.spyOn(console, "error"),
        vi.spyOn(console, "debug"),
      ];
      for (const log of logs) {
        log.mockImplementation(() => {
          throw new Error("Unexpected diagnostic write");
        });
      }
      const stdout = vi
        .spyOn(process.stdout, "write")
        .mockImplementation(() => true);
      const stderr = vi
        .spyOn(process.stderr, "write")
        .mockImplementation(() => true);
      let sanitized = false;
      let silent = false;
      try {
        const transport = createPiiValidatorTransport({
          baseUrl,
        });
        const error = await transport(request, context).catch(
          (caught: unknown) => caught
        );
        sanitized =
          error instanceof Error &&
          error.message === "Personal data prevention unavailable" &&
          !JSON.stringify(Object.getOwnPropertyDescriptors(error)).includes(
            "SYNTHETIC_"
          ) &&
          !Object.hasOwn(error, "cause");
        silent = [...logs, stdout, stderr].every(
          (log) => log.mock.calls.length === 0
        );
      } finally {
        for (const log of [...logs, stdout, stderr]) {
          log.mockRestore();
        }
      }
      expect(sanitized).toBe(true);
      expect(silent).toBe(true);
    }
  );

  it("uses the current invocation token without putting it in the batch body", async () => {
    const received = vi.fn();
    const baseUrl = await listen((req, res) => {
      let body = "";
      req.on("data", (chunk) => {
        body += chunk.toString();
      });
      req.on("end", () => {
        received({
          method: req.method,
          path: req.url,
          authorization: req.headers.authorization,
          correlationId: req.headers["x-correlation-id"],
          body: JSON.parse(body),
        });
        res.setHeader("Content-Type", "application/json");
        res.end(JSON.stringify(verdict));
      });
    });
    const transport = createPiiValidatorTransport({ baseUrl });
    await expect(transport(request, context)).resolves.toEqual(verdict);

    expect(received).toHaveBeenNthCalledWith(1, {
      method: "POST",
      path: "/detect",
      authorization: "Bearer SYNTHETIC_TECHNICAL_TOKEN",
      correlationId: context.correlationId,
      body: request,
    });
    const nextContext = { ...context, token: "SYNTHETIC_REFRESHED_TOKEN" };
    await expect(transport(request, nextContext)).resolves.toEqual(verdict);
    expect(received).toHaveBeenNthCalledWith(2, {
      method: "POST",
      path: "/detect",
      authorization: "Bearer SYNTHETIC_REFRESHED_TOKEN",
      correlationId: context.correlationId,
      body: request,
    });
  });
});

const batch = {
  fields: [
    { fieldId: "summary", text: "Synthetic summary" },
    { fieldId: "notes", text: "Synthetic notes" },
  ],
};
const accepted = {
  results: batch.fields.map(({ fieldId }) => ({
    fieldId,
    detectedCategories: [],
  })),
};

describe("application capability over real HTTP", () => {
  it.each(["clean", "pii", "http", "json", "reset"] as const)(
    "preserves batch/authentication and privacy with non-silent logging: %s",
    async (outcome) => {
      const input = {
        fields: [
          { fieldId: "subject", text: "SYNTHETIC_PRIVATE_SUBJECT" },
          { fieldId: "body", text: "SYNTHETIC_PRIVATE_BODY" },
        ],
      };
      const received = vi.fn();
      const response = {
        results: input.fields.map(({ fieldId }) => ({
          fieldId,
          detectedCategories:
            outcome === "pii" ? ["EMAIL_ADDRESS", "IT_PHONE_NUMBER"] : [],
        })),
      };
      const baseUrl = await listen((req, res) => {
        let body = "";
        req.on("data", (chunk) => {
          body += chunk.toString();
        });
        req.on("end", () => {
          received({
            method: req.method,
            path: req.url,
            authorization: req.headers.authorization,
            correlationId: req.headers["x-correlation-id"],
            body: JSON.parse(body),
          });
          if (outcome === "reset") {
            req.socket.destroy();
            return;
          }
          res.writeHead(outcome === "http" ? 503 : 200, {
            "Content-Type": "application/json",
          });
          res.end(
            outcome === "json"
              ? "SYNTHETIC_PRIVATE_BODY{"
              : JSON.stringify(response)
          );
        });
      });
      const interopToken = tokenManager();
      const output = [
        vi.spyOn(console, "log").mockImplementation(() => undefined),
        vi.spyOn(console, "warn").mockImplementation(() => undefined),
        vi.spyOn(console, "error").mockImplementation(() => undefined),
        vi.spyOn(console, "info").mockImplementation(() => undefined),
        vi.spyOn(console, "debug").mockImplementation(() => undefined),
      ];
      // Winston binds console methods at construction: install sinks before loading it.
      vi.resetModules();
      const { logger: createLogger } = await import("pagopa-interop-commons");
      const logger = createLogger({
        correlationId: applicationContext.correlationId,
      });
      const logs = [
        vi.spyOn(logger, "info"),
        vi.spyOn(logger, "warn"),
        vi.spyOn(logger, "error"),
        vi.spyOn(logger, "debug"),
      ];
      output.forEach((sink) => sink.mockClear());
      try {
        const prevention = createPersonalDataPrevention({
          transport: createPiiValidatorTransport({ baseUrl }),
          interopToken,
        });
        const result = prevention.assertAllowed(input, {
          ...applicationContext,
          logger,
        });
        if (outcome === "pii") {
          await expect(result).rejects.toMatchObject({
            code: "PERSONAL_DATA_REJECTED",
            detail: "Personal data rejected",
          });
        } else {
          await expect(result).resolves.toBeUndefined();
        }
        expect(received).toHaveBeenCalledExactlyOnceWith({
          method: "POST",
          path: "/detect",
          authorization: `Bearer ${context.token}`,
          correlationId: context.correlationId,
          body: input,
        });
        const technical = !["clean", "pii"].includes(outcome);
        expect(logs[1].mock.calls).toEqual(technical ? [[warning]] : []);
        const diagnostics = JSON.stringify(
          [...logs, ...output].map((sink) => sink.mock.calls)
        );
        expect(diagnostics).not.toContain("SYNTHETIC_");
        expect(diagnostics).not.toContain("EMAIL_ADDRESS");
        expect(diagnostics).not.toContain("IT_PHONE_NUMBER");
        if (technical) {
          expect(
            JSON.stringify(output.map((sink) => sink.mock.calls))
          ).toContain(warning);
          expect(
            JSON.stringify(output.map((sink) => sink.mock.calls))
          ).toContain(context.correlationId);
        } else {
          expect(output.every((sink) => sink.mock.calls.length === 0)).toBe(
            true
          );
        }
      } finally {
        vi.restoreAllMocks();
      }
    }
  );
});

describe("validated batch contract and public-export composition", () => {
  it.each([
    { fields: [] },
    {
      fields: Array.from({ length: 11 }, (_, i) => ({
        fieldId: `field-${i}`,
        text: "Synthetic",
      })),
    },
    { fields: [batch.fields[0], batch.fields[0]] },
    { fields: [{ fieldId: "", text: "Synthetic" }] },
    { fields: [{ fieldId: "notes", text: 17 }] },
    { ...batch, extra: "SYNTHETIC_PRIVATE" },
    { fields: [{ ...batch.fields[0], extra: "SYNTHETIC_PRIVATE" }] },
  ])("rejects invalid input before HTTP: %j", async (input) => {
    const received = vi.fn((_req: IncomingMessage, res: ServerResponse) =>
      res.end(JSON.stringify(accepted))
    );
    const baseUrl = await listen(received);
    await expect(
      createPiiValidatorTransport({ baseUrl })(input as typeof batch, context)
    ).rejects.toMatchObject({ code: "PERSONAL_DATA_PREVENTION_UNAVAILABLE" });

    expect(received).not.toHaveBeenCalled();
  });
  it.each([
    {},
    { results: [] },
    { results: [accepted.results[0]] },
    {
      results: [
        ...accepted.results,
        { fieldId: "extra", detectedCategories: [] },
      ],
    },
    { results: [...accepted.results].reverse() },
    {
      results: [{ fieldId: "summary" }, accepted.results[1]],
    },
    {
      results: [
        { fieldId: "different", detectedCategories: [] },
        accepted.results[1],
      ],
    },
    { ...accepted, extra: "SYNTHETIC_PRIVATE" },
    {
      results: [
        { ...accepted.results[0], extra: "SYNTHETIC_PRIVATE" },
        accepted.results[1],
      ],
    },
    {
      results: [
        { fieldId: "summary", detectedCategories: ["UNKNOWN"] },
        accepted.results[1],
      ],
    },
    {
      results: [
        {
          fieldId: "summary",
          detectedCategories: ["EMAIL_ADDRESS", "EMAIL_ADDRESS"],
        },
        accepted.results[1],
      ],
    },
    {
      results: [
        { fieldId: "summary", detectedCategories: false },
        accepted.results[1],
      ],
    },
  ])("requires a complete strict ordered verdict: %j", async (response) => {
    const baseUrl = await listen((_req, res) => {
      res.setHeader("Content-Type", "application/json");
      res.end(JSON.stringify(response));
    });
    const transport = createPiiValidatorTransport({
      baseUrl,
    });
    const error = await transport(batch, context).catch(
      (caught: unknown) => caught
    );
    expect(error).toMatchObject({
      code: "PERSONAL_DATA_PREVENTION_UNAVAILABLE",
    });
    expect(error).not.toHaveProperty("cause");
    expect(
      JSON.stringify(Object.getOwnPropertyDescriptors(error))
    ).not.toContain("SYNTHETIC_PRIVATE");
  });

  it.each([false, true])(
    "requires no categories for empty text (detected=%s)",
    async (detected) => {
      const input = { fields: [{ fieldId: "notes", text: "" }] };
      const baseUrl = await listen((_req, res) => {
        res.setHeader("Content-Type", "application/json");
        res.end(
          JSON.stringify({
            results: [
              {
                fieldId: "notes",
                detectedCategories: detected ? ["EMAIL_ADDRESS"] : [],
              },
            ],
          })
        );
      });
      const transport = createPiiValidatorTransport({
        baseUrl,
      });
      const outcome = transport(input, context);
      if (detected) {
        await expect(outcome).rejects.toMatchObject({
          code: "PERSONAL_DATA_PREVENTION_UNAVAILABLE",
        });
      } else {
        await expect(outcome).resolves.toEqual({
          results: [{ fieldId: "notes", detectedCategories: [] }],
        });
      }
    }
  );

  it.each(
    piiValidatorApi.PiiCategory.options.flatMap((category) =>
      [0, 1].map((index) => ({ category, index }))
    )
  )(
    "blocks $category on field $index without policy configuration",
    async ({ category, index }) => {
      const response = {
        results: accepted.results.map((result, i) => ({
          ...result,
          detectedCategories: i === index ? [category] : [],
        })),
      };
      const baseUrl = await listen((_req, res) => {
        res.setHeader("Content-Type", "application/json");
        res.end(JSON.stringify(response));
      });
      const transport = createPiiValidatorTransport({
        baseUrl,
      });
      await expect(
        createPersonalDataPrevention({
          transport,
          interopToken: tokenManager(),
        }).assertAllowed(batch, applicationContext)
      ).rejects.toMatchObject({
        code: "PERSONAL_DATA_REJECTED",
        detail: "Personal data rejected",
        message: "Personal data rejected",
      });
    }
  );

  it("sanitizes parser exceptions before HTTP without retaining causes", async () => {
    const sentinel = "SYNTHETIC_PRIVATE_EXCEPTION";
    const input = {
      get fields(): never {
        throw new Error(sentinel, { cause: sentinel });
      },
    };
    const error = await createPiiValidatorTransport({
      baseUrl: "http://127.0.0.1:1",
    })(input, context).catch((caught: unknown) => caught);
    expect(error).toMatchObject({
      code: "PERSONAL_DATA_PREVENTION_UNAVAILABLE",
    });
    expect(error).not.toHaveProperty("cause");
    expect(
      JSON.stringify(Object.getOwnPropertyDescriptors(error))
    ).not.toContain(sentinel);
  });

  it("validates the complete batch before rejecting detected personal data", async () => {
    const baseUrl = await listen((_req, res) => {
      res.setHeader("Content-Type", "application/json");
      res.end(
        JSON.stringify({
          results: [
            { fieldId: "summary", detectedCategories: ["EMAIL_ADDRESS"] },
            { fieldId: "wrong", detectedCategories: [] },
          ],
        })
      );
    });
    const transport = createPiiValidatorTransport({
      baseUrl,
    });
    await expect(transport(batch, context)).rejects.toMatchObject({
      code: "PERSONAL_DATA_PREVENTION_UNAVAILABLE",
    });
    const warn = vi.spyOn(genericLogger, "warn");
    await expect(
      createPersonalDataPrevention({
        transport,
        interopToken: tokenManager(),
      }).assertAllowed(batch, applicationContext)
    ).resolves.toBeUndefined();
    expect(warn).toHaveBeenCalledExactlyOnceWith(warning);
  });
});
