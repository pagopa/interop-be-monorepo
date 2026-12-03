/* eslint-disable @typescript-eslint/explicit-function-return-type */
import { AxiosError, AxiosHeaders } from "axios";
import { createServer } from "node:http";
import { AddressInfo } from "node:net";
import { bffApi, catalogApi } from "pagopa-interop-api-clients";
import * as commons from "pagopa-interop-commons";
import { authRole } from "pagopa-interop-commons";
import { generateToken } from "pagopa-interop-commons-test";
import { generateId } from "pagopa-interop-models";
import request from "supertest";
import { describe, expect, it, vi } from "vitest";

import { appBasePath } from "../../../src/config/appBasePath.js";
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

describe("Catalog HTTP fixture → real Catalog client/interceptors → real BFF service/router", () => {
  it.each([
    ["body status", () => ({ ...piiProblem(), status: 409 }), 400],
    ["HTTP status", piiProblem, 409],
    [
      "empty categories",
      () => ({
        ...piiProblem(),
        errors: [{ ...piiProblem().errors[0], detectedCategories: [] }],
      }),
      400,
    ],
    [
      "nonstring categories",
      () => ({
        ...piiProblem(),
        errors: [{ ...piiProblem().errors[0], detectedCategories: [42] }],
      }),
      400,
    ],
    [
      "empty category",
      () => ({
        ...piiProblem(),
        errors: [{ ...piiProblem().errors[0], detectedCategories: [""] }],
      }),
      400,
    ],
    [
      "duplicate metadata",
      () => ({
        ...piiProblem(),
        errors: [...piiProblem().errors, ...piiProblem().errors],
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
    [
      "unexpected field",
      () => ({
        ...piiProblem(),
        errors: [{ ...piiProblem().errors[0], fieldId: "name" }],
      }),
      400,
    ],
  ] as const)(
    "sanitizes %s at the real HTTP boundary",
    async (_name, makeBody, status) => {
      const server = createServer((_req, res) => {
        res.writeHead(status, { "Content-Type": "application/json" });
        res.end(JSON.stringify(makeBody()));
      });
      await new Promise<void>((resolve) =>
        server.listen(0, "127.0.0.1", resolve)
      );
      const original = clients.catalogProcessClient.updateEServiceDescription;
      const logs = captureLogs();
      try {
        const client = catalogApi.createProcessApiClient(
          `http://127.0.0.1:${(server.address() as AddressInfo).port}`
        );
        clients.catalogProcessClient.updateEServiceDescription =
          client.updateEServiceDescription.bind(client);
        const res = await postDescription();
        expect(res.status).toBe(500);
        expect(bffApi.Problem.parse(res.body)).toMatchObject({
          correlationId: res.headers["x-correlation-id"],
          errors: [{ code: "008-9991", detail: "Unexpected error" }],
        });
        const captured = JSON.stringify(logs.messages);
        expect(JSON.stringify(res.body) + captured).not.toMatch(
          /RAW_|EMAIL_ADDRESS|IT_FISCAL_CODE|detectedCategories|fieldId/
        );
        if (process.env.NODE_ENV !== "test") {
          expect(captured).toContain(
            "Invalid personal data rejection response"
          );
          expect(captured).toContain("[Error] POST http://127.0.0.1:");
        }
      } finally {
        logs.restore();
        clients.catalogProcessClient.updateEServiceDescription = original;
        await new Promise<void>((resolve, reject) =>
          server.close((error) => (error ? reject(error) : resolve()))
        );
      }
    }
  );
  it.each([
    "legacy",
    "unknown category",
    "ordinary error",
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
                status: 500,
                title: "Unexpected error",
                detail: "Synthetic upstream failure",
                rawInput: "RAW_INPUT_SENTINEL",
                token: "RAW_TOKEN_SENTINEL",
                cause: "RAW_CAUSE_SENTINEL",
                errors: [
                  { code: "001-9991", detail: "Synthetic upstream failure" },
                ],
              };
      const received: string[] = [];
      const server = createServer((req, res) => {
        received.push(`${req.method} ${req.url}`);
        res.writeHead(
          scenario === "ordinary error"
            ? 500
            : scenario === "technical error"
              ? 502
              : 400,
          { "Content-Type": "application/json" }
        );
        res.end(
          scenario === "technical error"
            ? "RAW_TECHNICAL_BODY_SENTINEL"
            : JSON.stringify(body)
        );
      });
      await new Promise<void>((resolve) =>
        server.listen(0, "127.0.0.1", resolve)
      );
      const original = clients.catalogProcessClient.updateEServiceDescription;
      const logs = captureLogs();
      try {
        const client = catalogApi.createProcessApiClient(
          `http://127.0.0.1:${(server.address() as AddressInfo).port}`
        );
        clients.catalogProcessClient.updateEServiceDescription =
          client.updateEServiceDescription.bind(client);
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
        const captured = JSON.stringify(logs.messages);
        expect(JSON.stringify(res.body) + captured).not.toMatch(
          /RAW_|FUTURE_CATEGORY_SENTINEL|detectedCategories|fieldId/
        );
        if (process.env.NODE_ENV !== "test") {
          expect(captured).toContain("[Error] POST http://127.0.0.1:");
          if (scenario === "ordinary error" || scenario === "technical error") {
            expect(captured).toContain(
              "Error updating description of eservice"
            );
          }
        }
      } finally {
        logs.restore();
        clients.catalogProcessClient.updateEServiceDescription = original;
        await new Promise<void>((resolve, reject) =>
          server.close((error) => (error ? reject(error) : resolve()))
        );
      }
    }
  );
  it("sanitizes throwing inspection without forwarding the original error to logging", async () => {
    const config = { headers: new AxiosHeaders() };
    const error = new AxiosError("RAW_CAUSE_SENTINEL", undefined, config);
    Object.defineProperty(error, "response", {
      get() {
        throw new Error("RAW_GETTER_SENTINEL");
      },
    });
    const original = clients.catalogProcessClient.updateEServiceDescription;
    const logs = captureLogs();
    try {
      clients.catalogProcessClient.updateEServiceDescription = vi
        .fn()
        .mockRejectedValue(error);
      const res = await postDescription();
      expect(res.status).toBe(500);
      expect(bffApi.Problem.parse(res.body).errors).toEqual([
        { code: "008-9991", detail: "Unexpected error" },
      ]);
      expect(JSON.stringify([res.body, logs.messages])).not.toContain("RAW_");
    } finally {
      logs.restore();
      clients.catalogProcessClient.updateEServiceDescription = original;
    }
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
    const received: string[] = [];
    const logs = captureLogs();
    const server = createServer((req, res) => {
      received.push(`${req.method} ${req.url}`);
      res.writeHead(400, { "Content-Type": "application/json" });
      res.end(
        JSON.stringify({
          ...problem,
          detail: "The description contains personal data",
          rawInput: "RAW_INPUT_SENTINEL",
          token: "RAW_TOKEN_SENTINEL",
          cause: "RAW_CAUSE_SENTINEL",
          errors: problem.errors.map((item) => ({
            ...item,
            detail: "The description contains personal data",
          })),
        })
      );
    });
    await new Promise<void>((resolve) =>
      server.listen(0, "127.0.0.1", resolve)
    );
    const original = clients.catalogProcessClient.updateEServiceDescription;
    try {
      const client = catalogApi.createProcessApiClient(
        `http://127.0.0.1:${(server.address() as AddressInfo).port}`
      );
      clients.catalogProcessClient.updateEServiceDescription =
        client.updateEServiceDescription.bind(client);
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
      const captured = JSON.stringify(logs.messages);
      expect(captured).not.toMatch(
        /RAW_|EMAIL_ADDRESS|IT_FISCAL_CODE|Non puoi|detectedCategories|fieldId/
      );
      if (process.env.NODE_ENV !== "test") {
        expect(captured).toContain("001-0079");
        expect(captured).toContain("[Error] POST http://127.0.0.1:");
      }
    } finally {
      logs.restore();
      clients.catalogProcessClient.updateEServiceDescription = original;
      await new Promise<void>((resolve, reject) =>
        server.close((error) => (error ? reject(error) : resolve()))
      );
    }
  });
});
