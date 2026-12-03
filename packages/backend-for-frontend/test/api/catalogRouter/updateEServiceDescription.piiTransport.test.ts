/* eslint-disable @typescript-eslint/explicit-function-return-type */
import { AxiosError, AxiosHeaders } from "axios";
import { createServer } from "node:http";
import { AddressInfo } from "node:net";
import { bffApi, catalogApi } from "pagopa-interop-api-clients";
import * as commons from "pagopa-interop-commons";
import { authRole } from "pagopa-interop-commons";
import { generateToken } from "pagopa-interop-commons-test";
import { emptyErrorMapper, generateId } from "pagopa-interop-models";
import request from "supertest";
import { describe, expect, it, vi } from "vitest";

import { appBasePath } from "../../../src/config/appBasePath.js";
import { makeApiProblem } from "../../../src/model/errors.js";
import { api, clients } from "../../vitest.api.setup.js";

// Observe calls while forwarding them to the unchanged real Winston logger.
// NODE_ENV=development additionally exercises the non-silent console transport.
const captureLogs = () => {
  const messages: string[] = [];
  const originalLogger = commons.logger;
  const factorySpy = vi
    .spyOn(commons, "logger")
    .mockImplementation((metadata) => {
      const real = originalLogger(metadata);
      return {
        ...real,
        warn: (message) => {
          messages.push(String(message));
          return real.warn(message);
        },
        error: (message) => {
          messages.push(String(message));
          return real.error(message);
        },
        info: (message) => {
          messages.push(String(message));
          return real.info(message);
        },
      };
    });
  const warn = commons.genericLogger.warn;
  const error = commons.genericLogger.error;
  const warnSpy = vi
    .spyOn(commons.genericLogger, "warn")
    .mockImplementation((message) => {
      messages.push(String(message));
      return warn(message);
    });
  const errorSpy = vi
    .spyOn(commons.genericLogger, "error")
    .mockImplementation((message) => {
      messages.push(String(message));
      return error(message);
    });
  return {
    messages,
    restore: () => {
      factorySpy.mockRestore();
      warnSpy.mockRestore();
      errorSpy.mockRestore();
    },
  };
};

const piiProblem = () => ({
  type: "about:blank",
  status: 400,
  title: "Personal data rejected",
  detail: "The description contains personal data",
  correlationId: "upstream-correlation",
  rawInput: "RAW_INPUT_SENTINEL",
  token: "RAW_TOKEN_SENTINEL",
  cause: "RAW_CAUSE_SENTINEL",
  errors: [
    {
      code: "001-0079",
      detail: "The description contains personal data",
      fieldId: "description",
      detectedCategories: ["EMAIL_ADDRESS", "IT_FISCAL_CODE"],
    },
  ],
});
const postDescription = () =>
  request(api)
    .post(`${appBasePath}/eservices/${generateId()}/description/update`)
    .set("Authorization", `Bearer ${generateToken(authRole.ADMIN_ROLE)}`)
    .send({ description: "RAW_INPUT_SENTINEL" });

const withCatalogClient = async (
  update: typeof clients.catalogProcessClient.updateEServiceDescription,
  run: (messages: string[]) => Promise<void>
) => {
  const original = clients.catalogProcessClient.updateEServiceDescription;
  const logs = captureLogs();
  try {
    clients.catalogProcessClient.updateEServiceDescription = update;
    await run(logs.messages);
  } finally {
    clients.catalogProcessClient.updateEServiceDescription = original;
    logs.restore();
  }
};

const withCatalogHttp = async (
  status: number,
  body: unknown,
  run: (fixture: { received: string[]; messages: string[] }) => Promise<void>
) => {
  const received: string[] = [];
  const server = createServer((req, res) => {
    received.push(`${req.method} ${req.url}`);
    res.writeHead(status, { "Content-Type": "application/json" });
    res.end(typeof body === "string" ? body : JSON.stringify(body));
  });
  try {
    await new Promise<void>((resolve, reject) => {
      server.once("error", reject);
      server.listen(0, "127.0.0.1", () => {
        server.removeListener("error", reject);
        resolve();
      });
    });
    const client = catalogApi.createProcessApiClient(
      `http://127.0.0.1:${(server.address() as AddressInfo).port}`
    );
    await withCatalogClient(
      client.updateEServiceDescription.bind(client),
      (messages) => run({ received, messages })
    );
  } finally {
    if (server.listening) {
      await new Promise<void>((resolve, reject) => {
        server.close((error) => (error ? reject(error) : resolve()));
        server.closeAllConnections();
      });
    }
  }
};

describe("Catalog HTTP fixture → real Catalog client/interceptors → real BFF service/router", () => {
  // Retain transport/body status disagreement, schema-invalid data and
  // schema-valid but inconsistent metadata/codes through the real interceptors.
  // Exhaustive metadata validation belongs to the converter unit suite.
  it.each([
    ["body status", () => ({ ...piiProblem(), status: 409 }), 400],
    ["HTTP status", piiProblem, 409],
    ["consistent 409", () => ({ ...piiProblem(), status: 409 }), 409],
    ["consistent 500", () => ({ ...piiProblem(), status: 500 }), 500],
    [
      "nonstring categories",
      () => ({
        ...piiProblem(),
        errors: [{ ...piiProblem().errors[0], detectedCategories: [42] }],
      }),
      400,
    ],
    [
      "mixed codes",
      () => ({
        ...piiProblem(),
        errors: [
          ...piiProblem().errors,
          {
            code: "001-0001",
            detail: "The description contains personal data",
          },
        ],
      }),
      400,
    ],
    [
      "partial metadata",
      () => ({
        ...piiProblem(),
        errors: [
          {
            code: "001-0079",
            detail: "The description contains personal data",
            fieldId: "description",
          },
        ],
      }),
      400,
    ],
  ] as const)(
    "preserves legacy mapping for %s at the real HTTP boundary",
    async (_name, makeBody, status) => {
      const body = makeBody();
      const before = JSON.stringify(body);
      await withCatalogHttp(status, body, async ({ messages }) => {
        const res = await postDescription();
        expect(JSON.stringify(body)).toBe(before);
        const baseline = makeApiProblem(
          { isAxiosError: true, response: { status, data: body } },
          emptyErrorMapper,
          {
            correlationId: generateId(),
            serviceName: "backend-for-frontend",
            endpoint: "POST /eservices/:eServiceId/description/update",
            logger: { warn: vi.fn(), error: vi.fn() },
          }
        );
        expect(res.status).toBe(baseline.status);
        expect(bffApi.Problem.parse(res.body)).toMatchObject({
          status: body.status,
          detail: body.detail,
          correlationId: body.correlationId,
          errors: body.errors.map(({ code, detail }) => ({ code, detail })),
        });
        expect(res.body.userMessage).toBe(
          "Non puoi inserire dati personali nel campo “Descrizione dell’e-service”. Rimuovi queste informazioni e riprova."
        );
        const captured = JSON.stringify(messages);
        expect(JSON.stringify(res.body) + captured).not.toMatch(
          /RAW_|EMAIL_ADDRESS|IT_FISCAL_CODE|detectedCategories|fieldId/
        );
        if (process.env.NODE_ENV !== "test") {
          expect(captured).toContain("[Error] POST http://127.0.0.1:");
        }
      });
    }
  );
  it.each([
    "legacy",
    "unknown category",
    "ordinary error",
    "ordinary 400",
    "technical error",
  ] as const)(
    "preserves the %s contract through the real HTTP client",
    async (scenario) => {
      const detail = "The description contains personal data";
      const legacy = {
        type: "about:blank",
        status: 400,
        title: "Personal data rejected",
        detail,
        correlationId: "upstream-correlation",
        errors: [{ code: "001-0079", detail }],
      };
      const genericCopy =
        "Non puoi inserire dati personali nel campo “Descrizione dell’e-service”. Rimuovi queste informazioni e riprova.";
      const body =
        scenario === "legacy"
          ? {
              ...legacy,
              rawInput: "RAW_INPUT_SENTINEL",
              token: "RAW_TOKEN_SENTINEL",
              cause: "RAW_CAUSE_SENTINEL",
              errors: legacy.errors.map((item) => ({
                ...item,
                extra: "RAW_EXTRA_SENTINEL",
              })),
            }
          : scenario === "unknown category"
            ? {
                ...piiProblem(),
                errors: [
                  {
                    ...piiProblem().errors[0],
                    detectedCategories: ["FUTURE_CATEGORY_SENTINEL"],
                  },
                ],
              }
            : {
                ...legacy,
                status: scenario === "ordinary 400" ? 400 : 500,
                title: "Unexpected error",
                detail: "Synthetic upstream failure",
                rawInput: "RAW_INPUT_SENTINEL",
                token: "RAW_TOKEN_SENTINEL",
                cause: "RAW_CAUSE_SENTINEL",
                errors: [
                  { code: "001-9991", detail: "Synthetic upstream failure" },
                ],
              };
      await withCatalogHttp(
        scenario === "ordinary error"
          ? 500
          : scenario === "technical error"
            ? 502
            : 400,
        scenario === "technical error"
          ? "RAW_TECHNICAL_BODY_SENTINEL"
          : scenario === "ordinary 400"
            ? {
                ...body,
                rawInput: undefined,
                token: undefined,
                cause: undefined,
              }
            : body,
        async ({ received, messages }) => {
          const res = await postDescription();
          expect(received).toHaveLength(1);
          expect(received[0]).toMatch(
            /^POST \/eservices\/[^/]+\/description\/update$/
          );
          expect(bffApi.Problem.safeParse(res.body).success).toBe(true);
          const problem = bffApi.Problem.parse(res.body);
          if (scenario === "legacy") {
            expect(res.status).toBe(400);
            expect(res.body).toEqual({ ...legacy, userMessage: genericCopy });
          } else if (scenario === "unknown category") {
            expect(res.status).toBe(400);
            expect(problem).toEqual({
              type: "about:blank",
              status: 400,
              title: "Personal data rejected",
              detail,
              correlationId: "upstream-correlation",
              errors: [{ code: "001-0079", detail }],
              userMessage: genericCopy,
            });
          } else if (scenario === "ordinary 400") {
            expect(res.status).toBe(400);
            expect(problem).toMatchObject({
              status: 400,
              title: body.title,
              detail: body.detail,
              correlationId: "upstream-correlation",
              errors: [
                { code: "001-9991", detail: "Synthetic upstream failure" },
              ],
            });
          } else {
            expect(res.status).toBe(500);
            expect(problem).toEqual({
              type: "about:blank",
              status: 500,
              title: "Unexpected error",
              detail: "Unexpected error",
              correlationId: res.headers["x-correlation-id"],
              errors: [{ code: "008-9991", detail: "Unexpected error" }],
            });
          }
          const captured = JSON.stringify(messages);
          expect(JSON.stringify(res.body) + captured).not.toMatch(
            /RAW_|FUTURE_CATEGORY_SENTINEL|detectedCategories|fieldId/
          );
          if (process.env.NODE_ENV !== "test") {
            expect(captured).toContain("[Error] POST http://127.0.0.1:");
            if (
              scenario === "ordinary error" ||
              scenario === "technical error"
            ) {
              expect(captured).toContain(
                "Error updating description of eservice"
              );
            }
          }
        }
      );
    }
  );
  it("keeps the ordinary generic 500 for a structurally invalid base Problem", async () => {
    await withCatalogHttp(
      400,
      { ...piiProblem(), title: null },
      async ({ messages }) => {
        const res = await postDescription();
        expect(res.status).toBe(500);
        expect(bffApi.Problem.parse(res.body)).toMatchObject({
          errors: [{ code: "008-9991", detail: "Unexpected error" }],
        });
        expect(JSON.stringify([res.body, messages])).not.toMatch(
          /RAW_|EMAIL_ADDRESS|detectedCategories|fieldId/
        );
      }
    );
  });
  it("sanitizes throwing inspection without forwarding the original error to logging", async () => {
    const config = { headers: new AxiosHeaders() };
    const error = new AxiosError("RAW_CAUSE_SENTINEL", undefined, config);
    Object.defineProperty(error, "response", {
      get() {
        throw new Error("RAW_GETTER_SENTINEL");
      },
    });
    await withCatalogClient(
      vi.fn().mockRejectedValue(error),
      async (messages) => {
        const res = await postDescription();
        expect(res.status).toBe(500);
        expect(bffApi.Problem.parse(res.body).errors).toEqual([
          { code: "008-9991", detail: "Unexpected error" },
        ]);
        expect(JSON.stringify([res.body, messages])).not.toContain("RAW_");
      }
    );
  });
  it("composes two categories without exposing internal metadata", async () => {
    const problem = {
      type: "about:blank",
      status: 400,
      title: "Personal data rejected",
      detail: "The description contains personal data",
      correlationId: "upstream-correlation",
      errors: [
        {
          code: "001-0079",
          detail: "The description contains personal data",
          fieldId: "description",
          detectedCategories: ["EMAIL_ADDRESS", "IT_FISCAL_CODE"],
        },
      ],
    };
    expect(catalogApi.Problem.parse(problem)).toEqual(problem);
    await withCatalogHttp(
      400,
      {
        ...problem,
        rawInput: "RAW_INPUT_SENTINEL",
        token: "RAW_TOKEN_SENTINEL",
        cause: "RAW_CAUSE_SENTINEL",
      },
      async ({ received, messages }) => {
        const id = generateId();
        const correlationId = generateId();
        const res = await request(api)
          .post(`${appBasePath}/eservices/${id}/description/update`)
          .set("Authorization", `Bearer ${generateToken(authRole.ADMIN_ROLE)}`)
          .set("X-Correlation-Id", correlationId)
          .send({ description: "Synthetic description" });
        const detail =
          "Non puoi inserire un indirizzo email o un codice fiscale nel campo “Descrizione dell’e-service”. Rimuovi queste informazioni e riprova.";
        expect(res.status).toBe(400);
        expect(bffApi.Problem.parse(res.body)).toEqual({
          type: "about:blank",
          status: 400,
          title: "Personal data rejected",
          detail: problem.detail,
          correlationId: "upstream-correlation",
          errors: [{ code: "001-0079", detail: problem.detail }],
          userMessage: detail,
        });
        expect(received).toEqual([`POST /eservices/${id}/description/update`]);
        const captured = JSON.stringify(messages);
        expect(captured).not.toMatch(
          /RAW_|EMAIL_ADDRESS|IT_FISCAL_CODE|Non puoi|detectedCategories|fieldId/
        );
        if (process.env.NODE_ENV !== "test") {
          expect(captured).toContain("001-0079");
          expect(captured).toContain("[Error] POST http://127.0.0.1:");
        }
      }
    );
  });
});
