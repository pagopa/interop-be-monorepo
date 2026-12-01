import {
  createServer,
  IncomingMessage,
  ServerResponse,
  Server,
} from "node:http";
import { AddressInfo } from "node:net";
import { piiValidatorApi } from "pagopa-interop-api-clients";
import {
  createPersonalDataPrevention,
  genericLogger,
} from "pagopa-interop-commons";
import { afterEach, describe, expect, it, vi } from "vitest";

const { createPiiValidatorTransport } = piiValidatorApi;

const request = {
  fields: [{ fieldId: "notes", text: "SYNTHETIC_PRIVATE_TEXT" }],
};
const context = { correlationId: "synthetic-correlation" };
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
        tokenProvider: async () => "SYNTHETIC_TECHNICAL_TOKEN",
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

  it("sanitizes token provider failure before any HTTP request", async () => {
    const received = vi.fn((_req: IncomingMessage, res: ServerResponse) =>
      res.end()
    );
    const baseUrl = await listen(received);
    const error = await createPiiValidatorTransport({
      baseUrl,
      tokenProvider: async () => {
        throw new Error("SYNTHETIC_TECHNICAL_TOKEN");
      },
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
    expect(received).not.toHaveBeenCalled();
  });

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
        tokenProvider: async () => "SYNTHETIC_TECHNICAL_TOKEN",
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
      tokenProvider: async () => "SYNTHETIC_TECHNICAL_TOKEN",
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

  it("waits for the token before starting HTTP", async () => {
    const received = vi.fn((_req: IncomingMessage, res: ServerResponse) => {
      res.setHeader("Content-Type", "application/json");
      res.end(JSON.stringify(verdict));
    });
    const baseUrl = await listen(received);
    let releaseToken!: (token: string) => void;
    const token = new Promise<string>((resolve) => {
      releaseToken = resolve;
    });
    const transport = createPiiValidatorTransport({
      baseUrl,
      tokenProvider: () => token,
    });
    let settled = false;
    const pending = transport(request, context).finally(() => {
      settled = true;
    });
    const outcome = pending.then(
      (value) => ({ value }),
      (error: unknown) => ({ error })
    );
    try {
      await new Promise((resolve) => setTimeout(resolve, 150));
      expect(settled).toBe(false);
      expect(received).not.toHaveBeenCalled();
    } finally {
      releaseToken("SYNTHETIC_TECHNICAL_TOKEN");
      await expect(outcome).resolves.toEqual({ value: verdict });
    }
    expect(received).toHaveBeenCalledTimes(1);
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
        tokenProvider: async () => "SYNTHETIC_TECHNICAL_TOKEN",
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
      const tokenProvider = vi.fn(async () => "SYNTHETIC_TECHNICAL_TOKEN");
      const error = await createPiiValidatorTransport({
        baseUrl,
        tokenProvider,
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
      expect(tokenProvider).toHaveBeenCalledTimes(1);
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
        tokenProvider: async () => "SYNTHETIC_TECHNICAL_TOKEN",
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
          tokenProvider: async () => "SYNTHETIC_TECHNICAL_TOKEN",
        });
        const error = await createPersonalDataPrevention({
          transport,
        })
          .assertAllowed(request, context)
          .catch((caught: unknown) => caught);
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

  it("posts the batch with a technical bearer and correlation header", async () => {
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
    const tokenProvider = vi.fn(async () => "SYNTHETIC_TECHNICAL_TOKEN");
    const transport = createPiiValidatorTransport({ baseUrl, tokenProvider });
    await expect(transport(request, context)).resolves.toEqual(verdict);
    expect(tokenProvider).toHaveBeenCalledTimes(1);
    expect(received).toHaveBeenCalledExactlyOnceWith({
      method: "POST",
      path: "/detect",
      authorization: "Bearer SYNTHETIC_TECHNICAL_TOKEN",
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
  ])(
    "rejects invalid input before token acquisition or HTTP: %j",
    async (input) => {
      const received = vi.fn((_req: IncomingMessage, res: ServerResponse) =>
        res.end(JSON.stringify(accepted))
      );
      const baseUrl = await listen(received);
      const tokenProvider = vi.fn(async () => "SYNTHETIC_TECHNICAL_TOKEN");
      await expect(
        createPiiValidatorTransport({ baseUrl, tokenProvider })(
          input as typeof batch,
          context
        )
      ).rejects.toMatchObject({ code: "PERSONAL_DATA_PREVENTION_UNAVAILABLE" });
      expect(tokenProvider).not.toHaveBeenCalled();
      expect(received).not.toHaveBeenCalled();
    }
  );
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
      tokenProvider: async () => "SYNTHETIC_TECHNICAL_TOKEN",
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
        tokenProvider: async () => "SYNTHETIC_TECHNICAL_TOKEN",
      });
      const outcome = createPersonalDataPrevention({ transport }).assertAllowed(
        input,
        context
      );
      if (detected) {
        await expect(outcome).rejects.toMatchObject({
          code: "PERSONAL_DATA_PREVENTION_UNAVAILABLE",
        });
      } else {
        await expect(outcome).resolves.toBeUndefined();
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
        tokenProvider: async () => "SYNTHETIC_TECHNICAL_TOKEN",
      });
      await expect(
        createPersonalDataPrevention({ transport }).assertAllowed(
          batch,
          context
        )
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
    const tokenProvider = vi.fn(async () => "SYNTHETIC_TECHNICAL_TOKEN");
    const error = await createPiiValidatorTransport({
      baseUrl: "http://127.0.0.1:1",
      tokenProvider,
    })(input, context).catch((caught: unknown) => caught);
    expect(error).toMatchObject({
      code: "PERSONAL_DATA_PREVENTION_UNAVAILABLE",
    });
    expect(error).not.toHaveProperty("cause");
    expect(
      JSON.stringify(Object.getOwnPropertyDescriptors(error))
    ).not.toContain(sentinel);
    expect(tokenProvider).not.toHaveBeenCalled();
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
      tokenProvider: async () => "SYNTHETIC_TECHNICAL_TOKEN",
    });
    await expect(
      createPersonalDataPrevention({ transport }).assertAllowed(batch, context)
    ).rejects.toMatchObject({ code: "PERSONAL_DATA_PREVENTION_UNAVAILABLE" });
  });
});
