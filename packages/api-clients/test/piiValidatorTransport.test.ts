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
  PiiCategory,
  piiCategories,
  personalDataPreventionUnavailable,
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
  correlationId: "synthetic-correlation" as AppContext["correlationId"],
  token: "SYNTHETIC_TECHNICAL_TOKEN",
};
const applicationContext = {
  correlationId: context.correlationId,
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
function expectUnavailable(error: unknown): void {
  // Use the shared factory's InternalError constructor without a transitive import.
  expect(error).toBeInstanceOf(personalDataPreventionUnavailable().constructor);
  expect(error).toMatchObject({
    code: "PERSONAL_DATA_PREVENTION_UNAVAILABLE",
    message: "Personal data prevention unavailable",
    detail: "Personal data prevention unavailable",
  });
  expect(error).not.toHaveProperty("cause");
  expect(JSON.stringify(Object.getOwnPropertyDescriptors(error))).not.toContain(
    "SYNTHETIC_"
  );
}
function sendJson(res: ServerResponse, body: unknown): void {
  res.setHeader("Content-Type", "application/json");
  res.end(JSON.stringify(body));
}
function captureRequest(
  req: IncomingMessage,
  received: (request: unknown) => void,
  respond: () => void
): void {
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
    respond();
  });
}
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
  it("keeps the complete shared and generated category vocabularies equal", () => {
    expect(piiValidatorApi.PiiCategory.options).toEqual(piiCategories);
    expect(PiiCategory.options).toEqual(piiCategories);
  });
  it.each([
    {
      name: "HTTP 400",
      status: 400,
      body: { detail: request.fields[0].text, token: context.token },
    },
    {
      name: "HTTP 503",
      status: 503,
      body: { detail: request.fields[0].text, token: context.token },
    },
    {
      name: "malicious HTTP 200 verdict",
      status: 200,
      body: {
        results: [
          { fieldId: "notes", detectedCategories: [request.fields[0].text] },
        ],
        token: context.token,
      },
    },
    { name: "invalid JSON", status: 200, body: "SYNTHETIC_PRIVATE_TEXT{" },
  ])(
    "sanitizes $name with one attempt and no diagnostics",
    async ({ status, body }) => {
      const received = vi.fn();
      const baseUrl = await listen((_req, res) => {
        received();
        res.writeHead(status, { "Content-Type": "application/json" });
        res.end(typeof body === "string" ? body : JSON.stringify(body));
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
        vi.spyOn(process.stdout, "write").mockImplementation(() => true),
        vi.spyOn(process.stderr, "write").mockImplementation(() => true),
      ];
      try {
        const error = await createPiiValidatorTransport({ baseUrl })(
          request,
          context
        ).catch((caught: unknown) => caught);
        expectUnavailable(error);
        expect(received).toHaveBeenCalledTimes(1);
        for (const log of logs) {
          expect(log).not.toHaveBeenCalled();
        }
      } finally {
        logs.forEach((log) => log.mockRestore());
      }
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
      expectUnavailable(error);
      expect(redirected).not.toHaveBeenCalled();
      expect(attempts).toHaveBeenCalledTimes(1);
    }
  );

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
      expectUnavailable(error);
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
      expectUnavailable(error);

      expect(received).toHaveBeenCalledTimes(failure === "refused" ? 0 : 1);
    }
  );

  it("times out a delayed HTTP response after three seconds with a sanitized error", async () => {
    const received = vi.fn();
    let responseTimer: ReturnType<typeof setTimeout> | undefined;
    const baseUrl = await listen((req, res) => {
      req.resume();
      received();
      responseTimer = setTimeout(() => sendJson(res, verdict), 4_000);
    });
    const started = performance.now();
    try {
      const error = await createPiiValidatorTransport({ baseUrl })(
        request,
        context
      ).catch((caught: unknown) => caught);
      expectUnavailable(error);
      expect(performance.now() - started).toBeGreaterThanOrEqual(2_500);
      expect(performance.now() - started).toBeLessThan(4_000);
      expect(received).toHaveBeenCalledTimes(1);
    } finally {
      clearTimeout(responseTimer);
    }
  });

  it("accepts a response after the former two-second PII timeout", async () => {
    const received = vi.fn((req: IncomingMessage, res: ServerResponse) => {
      req.resume();
      setTimeout(() => {
        sendJson(res, verdict);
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

  it("uses the current invocation token without putting it in the batch body", async () => {
    const received = vi.fn();
    const baseUrl = await listen((req, res) => {
      captureRequest(req, received, () => {
        sendJson(res, verdict);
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
  it("fails open after three seconds when the HTTP server never responds", async () => {
    const received = vi.fn();
    const baseUrl = await listen((req) => {
      req.resume();
      received();
    });
    const warn = vi.spyOn(genericLogger, "warn");
    const prevention = createPersonalDataPrevention({
      transport: createPiiValidatorTransport({ baseUrl }),
      interopToken: tokenManager(),
    });
    const started = performance.now();
    const operation = prevention.assertAllowed(request, applicationContext);
    let watchdog: ReturnType<typeof setTimeout> | undefined;
    try {
      const result = await Promise.race([
        operation.then(() => "allowed"),
        new Promise<string>((resolve) => {
          watchdog = setTimeout(() => resolve("still pending"), 4_000);
        }),
      ]);
      expect(result).toBe("allowed");
      expect(performance.now() - started).toBeGreaterThanOrEqual(2_500);
      expect(performance.now() - started).toBeLessThan(4_000);
      expect(received).toHaveBeenCalledTimes(1);
      expect(warn).toHaveBeenCalledExactlyOnceWith(warning);
    } finally {
      clearTimeout(watchdog);
      servers[servers.length - 1].closeAllConnections();
      await operation;
    }
  });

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
        captureRequest(req, received, () => {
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
      try {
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
          for (const sink of output) {
            expect(sink).not.toHaveBeenCalled();
          }
        }
      } finally {
        vi.restoreAllMocks();
      }
    }
  );
});

describe("validated batch contract and public-export composition", () => {
  it.each([10, 11, 20])("round-trips %s fields through HTTP", async (count) => {
    const input = {
      fields: Array.from({ length: count }, (_, index) => ({
        fieldId: `field-${index}`,
        text: index % 2 === 0 ? "SYNTHETIC_PRIVATE_TEXT" : "",
      })),
    };
    const output = {
      results: input.fields.map(({ fieldId, text }) => ({
        fieldId,
        detectedCategories: text === "" ? [] : ["EMAIL_ADDRESS"],
      })),
    };
    const received = vi.fn();
    const baseUrl = await listen((req, res) =>
      captureRequest(req, received, () => sendJson(res, output))
    );

    await expect(
      createPiiValidatorTransport({ baseUrl })(input, context)
    ).resolves.toEqual(output);
    expect(received).toHaveBeenCalledExactlyOnceWith({
      method: "POST",
      path: "/detect",
      authorization: `Bearer ${context.token}`,
      correlationId: context.correlationId,
      body: input,
    });
  });

  it.each([
    ["empty batch", { fields: [] }],
    ["missing fields", {}],
    ["missing text", { fields: [{ fieldId: "notes" }] }],
    ["missing field ID", { fields: [{ text: "Synthetic" }] }],
    ["wrong field ID type", { fields: [{ fieldId: 17, text: "Synthetic" }] }],
    [
      "oversized batch",
      {
        fields: Array.from({ length: 21 }, (_, i) => ({
          fieldId: `field-${i}`,
          text: "Synthetic",
        })),
      },
    ],
    ["duplicate field IDs", { fields: [batch.fields[0], batch.fields[0]] }],
    ["empty field ID", { fields: [{ fieldId: "", text: "Synthetic" }] }],
    ["wrong text type", { fields: [{ fieldId: "notes", text: 17 }] }],
    ["extra request property", { ...batch, extra: "SYNTHETIC_PRIVATE" }],
    [
      "extra field property",
      { fields: [{ ...batch.fields[0], extra: "SYNTHETIC_PRIVATE" }] },
    ],
  ] as const)("rejects %s before HTTP", async (_name, input) => {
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
    ["missing results", {}],
    ["empty results", { results: [] }],
    ["missing field result", { results: [accepted.results[0]] }],
    [
      "extra field result",
      {
        results: [
          ...accepted.results,
          { fieldId: "extra", detectedCategories: [] },
        ],
      },
    ],
    ["reordered results", { results: [...accepted.results].reverse() }],
    [
      "missing categories",
      {
        results: [{ fieldId: "summary" }, accepted.results[1]],
      },
    ],
    [
      "mismatched field ID",
      {
        results: [
          { fieldId: "different", detectedCategories: [] },
          accepted.results[1],
        ],
      },
    ],
    ["extra response property", { ...accepted, extra: "SYNTHETIC_PRIVATE" }],
    [
      "extra result property",
      {
        results: [
          { ...accepted.results[0], extra: "SYNTHETIC_PRIVATE" },
          accepted.results[1],
        ],
      },
    ],
    [
      "unknown category",
      {
        results: [
          { fieldId: "summary", detectedCategories: ["UNKNOWN"] },
          accepted.results[1],
        ],
      },
    ],
    [
      "duplicate categories",
      {
        results: [
          {
            fieldId: "summary",
            detectedCategories: ["EMAIL_ADDRESS", "EMAIL_ADDRESS"],
          },
          accepted.results[1],
        ],
      },
    ],
    [
      "wrong categories type",
      {
        results: [
          { fieldId: "summary", detectedCategories: false },
          accepted.results[1],
        ],
      },
    ],
  ] as const)("rejects %s in the wire verdict", async (_name, response) => {
    const baseUrl = await listen((_req, res) => {
      sendJson(res, response);
    });
    const transport = createPiiValidatorTransport({
      baseUrl,
    });
    const error = await transport(batch, context).catch(
      (caught: unknown) => caught
    );
    expectUnavailable(error);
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
    expectUnavailable(error);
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
