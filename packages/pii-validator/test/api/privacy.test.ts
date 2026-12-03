/* eslint-disable functional/immutable-data */
import { Application } from "express";
import { constants } from "http2";
import moo from "moo";
import { authRole } from "pagopa-interop-commons";
import { generateToken } from "pagopa-interop-commons-test";
import {
  CorrelationId,
  InternalError,
  generateId,
  serviceName,
} from "pagopa-interop-models";
import request from "supertest";
import validator from "validator";
import { beforeEach, describe, expect, it, vi } from "vitest";

import {
  applicationAuditBeginMiddleware,
  applicationAuditEndMiddleware,
} from "../../../application-audit/src/middlewares.js";
import { createApp } from "../../src/app.js";
import { config } from "../../src/config/config.js";
import {
  invalidDetectionResponse,
  piiRecognitionFailed,
  piiTokenizationFailed,
} from "../../src/model/errors.js";
import {
  DetectionService,
  detectionServiceBuilder,
} from "../../src/services/detectionService.js";
import { PiiSuspectsStore } from "../../src/services/piiSuspectsStore.js";
import { italianDriverLicensePatterns } from "../../src/services/regexRules.js";
import { auditCapture } from "../auditCapture.js";
import { logCapture } from "../logCapture.js";

const detectionService = detectionServiceBuilder();
const correlationId = generateId<CorrelationId>();
const token = generateToken(authRole.INTERNAL_ROLE);
const sentinel = "SENSITIVE_SENTINEL_9f7b";

const successfulService: DetectionService = {
  detect: async ({ fields }) => ({
    results: fields.map(({ fieldId }) => ({ fieldId, detectedCategories: [] })),
  }),
};

const authenticatedRequest = (api: Application, path = "/detect") =>
  request(api)
    .post(path)
    .set("X-Correlation-Id", correlationId)
    .set("Authorization", `Bearer ${token}`);

const createPrivacyApp = async (
  service = detectionServiceBuilder(),
  piiSuspectsStore: PiiSuspectsStore = { save: async () => undefined }
) => {
  const [auditBeginMiddleware, auditEndMiddleware] = await Promise.all([
    applicationAuditBeginMiddleware(serviceName.PII_VALIDATOR, config),
    applicationAuditEndMiddleware(serviceName.PII_VALIDATOR, config),
  ]);

  return createApp(service, piiSuspectsStore, {
    auditBeginMiddleware,
    auditEndMiddleware,
  });
};

const assertPrivacyBoundary = async (
  response: request.Response
): Promise<void> => {
  await new Promise<void>((resolve) => setImmediate(resolve));

  const logs = logCapture.entries.join("\n");
  const audit = JSON.stringify(auditCapture.entries);

  expect(logs).toContain("POST");
  expect(logs).toContain("/detect");
  expect(auditCapture.entries).toHaveLength(2);
  expect(auditCapture.entries).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ endpoint: "/detect", httpMethod: "POST" }),
      expect.objectContaining({ endpoint: "/detect", httpMethod: "POST" }),
    ])
  );
  expect(JSON.stringify(response.body)).not.toContain(sentinel);
  expect(logs).not.toContain(sentinel);
  expect(audit).not.toContain(sentinel);
};

beforeEach(() => {
  auditCapture.entries.splice(0);
  logCapture.entries.splice(0);
});

describe("privacy-safe HTTP boundary", () => {
  it.each([
    piiRecognitionFailed,
    piiTokenizationFailed,
    invalidDetectionResponse,
  ])(
    "logs only the safe code from %s with a generic public response",
    async (makeError) => {
      const error = makeError();
      // Even recognized errors must never expose other properties.
      error.message = sentinel;
      error.detail = sentinel;
      error.cause = new Error(sentinel);
      const response = await authenticatedRequest(
        await createPrivacyApp({
          detect: async () => {
            throw error;
          },
        })
      ).send({ fields: [{ fieldId: "title", text: sentinel }] });

      expect(response.status).toBe(constants.HTTP_STATUS_INTERNAL_SERVER_ERROR);
      expect(logCapture.entries.join("\n")).toContain(
        `PII detection failed: ${error.code}`
      );
      expect(JSON.stringify(response.body)).not.toContain(error.code);
      await assertPrivacyBoundary(response);
    }
  );

  it.each([
    [
      "unknown InternalError code",
      new InternalError({ code: sentinel, detail: sentinel }),
    ],
    [
      "plain object with a known code",
      { code: "piiRecognitionFailed", message: sentinel },
    ],
  ])("redacts %s without emitting a diagnostic code", async (_name, error) => {
    const response = await authenticatedRequest(
      await createPrivacyApp({
        detect: async () => {
          throw error;
        },
      })
    ).send({ fields: [{ fieldId: "title", text: sentinel }] });
    expect(response.status).toBe(constants.HTTP_STATUS_INTERNAL_SERVER_ERROR);
    expect(logCapture.entries.join("\n")).not.toContain(
      "PII detection failed:"
    );
    await assertPrivacyBoundary(response);
  });

  it("logs the response-validation code for an inconsistent service result", async () => {
    const response = await authenticatedRequest(
      await createPrivacyApp({ detect: async () => ({ results: [] }) })
    ).send({ fields: [{ fieldId: "title", text: sentinel }] });
    expect(response.status).toBe(constants.HTTP_STATUS_INTERNAL_SERVER_ERROR);
    expect(logCapture.entries.join("\n")).toContain(
      "PII detection failed: invalidDetectionResponse"
    );
    expect(JSON.stringify(response.body)).not.toContain(
      "invalidDetectionResponse"
    );
    await assertPrivacyBoundary(response);
  });

  it("sanitizes fiscal checker failures after a successful field", async () => {
    const fiscalCode = "RSSMRA80A01H501U";
    const original = validator.isTaxID;
    const checker = vi
      .spyOn(validator, "isTaxID")
      .mockImplementation((value, locale) => {
        if (value === fiscalCode) {
          throw new Error(sentinel, { cause: new Error(sentinel) });
        }
        return original(value, locale);
      });
    const body = {
      fields: [
        { fieldId: "first", text: "qa@example.com" },
        { fieldId: "fiscal", text: fiscalCode },
      ],
    };
    try {
      const error = await detectionService
        .detect(body)
        .catch((failure: unknown) => failure);
      expect(error).toBeInstanceOf(Error);
      if (!(error instanceof Error))
        throw new Error("Expected sanitized failure");
      expect(error.message).toBe("PII recognition failed");
      expect(error.cause).toBeUndefined();
      expect(error.stack).not.toContain(sentinel);
      const response = await authenticatedRequest(
        await createPrivacyApp()
      ).send(body);
      expect(response.status).toBe(constants.HTTP_STATUS_INTERNAL_SERVER_ERROR);
      expect(response.body).not.toHaveProperty("results");
      expect(checker).toHaveBeenCalledWith(fiscalCode, "it-IT");
      await assertPrivacyBoundary(response);
      expect(
        JSON.stringify([
          response.body,
          logCapture.entries,
          auditCapture.entries,
        ])
      ).not.toContain(fiscalCode);
    } finally {
      checker.mockRestore();
    }
  });

  it.each([
    ["isCieCandidate", "CA12345AA"],
    ["isItalianDriverLicenseCandidate", "U1B123456C"],
  ] as const)(
    "sanitizes %s failures and discards prior batch results",
    async (name, text) => {
      const identityCheck = validator.isIdentityCard;
      const licencePattern = italianDriverLicensePatterns.letterPrefixedSerial;
      const licenceCheck = licencePattern.test.bind(licencePattern);
      const original =
        name === "isCieCandidate"
          ? (value: string) => identityCheck(value, "IT")
          : licenceCheck;
      const failOnDocument = (value: string) => {
        if (value === text) {
          throw new Error(`document failed: ${sentinel}`, {
            cause: new Error(sentinel),
          });
        }
        return original(value);
      };
      const checker =
        name === "isCieCandidate"
          ? vi
              .spyOn(validator, "isIdentityCard")
              .mockImplementation(failOnDocument)
          : vi.spyOn(licencePattern, "test").mockImplementation(failOnDocument);
      const body = {
        fields: [
          { fieldId: "first", text: "qa@example.com" },
          { fieldId: "document", text },
        ],
      };
      try {
        const error = await detectionService
          .detect(body)
          .catch((failure: unknown) => failure);
        expect(error).toBeInstanceOf(Error);
        if (!(error instanceof Error))
          throw new Error("Expected sanitized failure");
        expect(error.message).toBe("PII recognition failed");
        expect(error.cause).toBeUndefined();
        expect(error.stack).not.toContain(sentinel);
        const response = await authenticatedRequest(
          await createPrivacyApp()
        ).send(body);
        expect(response.status).toBe(
          constants.HTTP_STATUS_INTERNAL_SERVER_ERROR
        );
        expect(response.body).not.toHaveProperty("results");
        expect(checker.mock.calls.map(([value]) => value)).toContain(text);
        await assertPrivacyBoundary(response);
      } finally {
        checker.mockRestore();
      }
    }
  );

  it("returns document categories per field without exposing their values", async () => {
    const response = await authenticatedRequest(await createPrivacyApp()).send({
      fields: [
        { fieldId: "identity", text: "CA12345AA" },
        { fieldId: "licence", text: "U1B123456C" },
        { fieldId: "fiscal", text: "RSSMRA80A01H501U" },
      ],
    });
    expect(response.status).toBe(constants.HTTP_STATUS_OK);
    expect(response.body).toEqual({
      results: [
        { fieldId: "identity", detectedCategories: ["IT_CIE"] },
        { fieldId: "licence", detectedCategories: ["IT_DRIVER_LICENSE"] },
        { fieldId: "fiscal", detectedCategories: ["IT_FISCAL_CODE"] },
      ],
    });
    await assertPrivacyBoundary(response);
    const exposed = JSON.stringify([
      response.body,
      logCapture.entries,
      auditCapture.entries,
    ]);
    expect(exposed).not.toContain("CA12345AA");
    expect(exposed).not.toContain("U1B123456C");
    expect(exposed).not.toContain("RSSMRA80A01H501U");
  });

  it("redacts malformed JSON from the response, complete logs and real audit payloads", async () => {
    const api = await createPrivacyApp(successfulService);
    const response = await authenticatedRequest(api)
      .set("Content-Type", "application/json")
      .send(`{"text":"${sentinel}"`);

    expect(response.status).toBe(constants.HTTP_STATUS_BAD_REQUEST);
    expect(response.headers["content-type"]).toMatch(
      /^application\/problem\+json\b/
    );
    await assertPrivacyBoundary(response);
  });

  it("does not log or audit query-string values", async () => {
    const api = await createPrivacyApp(successfulService);
    const response = await authenticatedRequest(
      api,
      `/detect?probe=${sentinel}`
    ).send({ fields: [{ fieldId: "title", text: "synthetic neutral text" }] });

    expect(response.status).toBe(constants.HTTP_STATUS_OK);
    await assertPrivacyBoundary(response);
  });

  it("redacts unexpected detector errors from the response, complete logs and real audit payloads", async () => {
    const failingService: DetectionService = {
      detect: async () => {
        throw new Error(`detector failed: ${sentinel}`, {
          cause: new Error(`cause: ${sentinel}`),
        });
      },
    };
    const api = await createPrivacyApp(failingService);
    const response = await authenticatedRequest(api).send({
      fields: [{ fieldId: "title", text: sentinel }],
    });

    expect(response.status).toBe(constants.HTTP_STATUS_INTERNAL_SERVER_ERROR);
    expect(response.headers["content-type"]).toMatch(
      /^application\/problem\+json\b/
    );
    await assertPrivacyBoundary(response);
  });

  it("redacts a second-field checker failure without returning the first result", async () => {
    const isEmail = validator.isEmail;
    const checker = vi.spyOn(validator, "isEmail");
    checker.mockImplementation((candidate) => {
      if (candidate.includes(sentinel)) {
        throw new Error(`checker failed: ${sentinel}`, {
          cause: new Error(`checker cause: ${sentinel}`),
        });
      }
      return isEmail(candidate);
    });
    try {
      const error = await detectionService
        .detect({
          fields: [
            { fieldId: "first", text: "qa@example.com" },
            { fieldId: "title", text: `Contatto: ${sentinel}@example.com` },
          ],
        })
        .catch((failure: unknown) => failure);
      expect(error).toBeInstanceOf(Error);
      if (!(error instanceof Error))
        throw new Error("Expected a sanitized error");
      expect(
        JSON.stringify({
          message: error.message,
          cause: error.cause,
          stack: error.stack,
        })
      ).not.toContain(sentinel);
      expect(error.message).toBe("PII recognition failed");
      expect(error.cause).toBeUndefined();
      const api = await createPrivacyApp();
      const response = await authenticatedRequest(api).send({
        fields: [
          { fieldId: "first", text: "qa@example.com" },
          { fieldId: "title", text: `Contatto: ${sentinel}@example.com` },
        ],
      });
      expect(checker).toHaveBeenNthCalledWith(1, "qa@example.com");
      expect(checker).toHaveBeenNthCalledWith(2, `${sentinel}@example.com`);
      expect(response.status).toBe(constants.HTTP_STATUS_INTERNAL_SERVER_ERROR);
      expect(response.body).not.toHaveProperty("results");
      await assertPrivacyBoundary(response);
    } finally {
      checker.mockRestore();
    }
  });

  it.each([
    ["compile", "cold"],
    ["clone", "cold"],
    ["clone", "warm"],
    ["reset", "cold"],
    ["reset", "warm"],
    ["next", "cold"],
    ["next", "warm"],
  ] as const)(
    "sanitizes %s failures with a %s cache at the actual HTTP boundary",
    async (stage, cache) => {
      // Preserve the objects used by the console writers and Kafka producer.
      vi.doMock("../logCapture.js", () => ({ logCapture }));
      vi.doMock("../auditCapture.js", () => ({ auditCapture }));
      vi.resetModules();
      const { default: currentMoo } = await import("moo");
      const { detectionServiceBuilder: currentBuilder } =
        await import("../../src/services/detectionService.js");
      const { createApp: currentCreateApp } = await import("../../src/app.js");
      const service = currentBuilder();
      if (cache === "warm") {
        await service.detect({
          fields: [{ fieldId: "warm", text: "qa@example.com" }],
        });
      }
      const prototype: moo.Lexer = Object.getPrototypeOf(
        currentMoo.compile({ fallback: currentMoo.fallback })
      );
      const fail = (): never => {
        throw new Error(`Moo failed: ${sentinel}`, {
          cause: new Error(`raw source: ${sentinel}`),
        });
      };
      // Constructor resets have no input; inject only the real scan reset.
      const reset = prototype.reset;
      const fault =
        stage === "compile"
          ? vi.spyOn(currentMoo, "compile").mockImplementation(fail)
          : stage === "reset"
            ? vi.spyOn(prototype, "reset").mockImplementation(function (
                this: moo.Lexer,
                ...args: Parameters<moo.Lexer["reset"]>
              ) {
                if (args[0] !== undefined) return fail();
                return reset.apply(this, args);
              })
            : vi.spyOn(prototype, stage).mockImplementation(fail);
      try {
        const body = {
          fields: [{ fieldId: "title", text: `qa@${sentinel}.com` }],
        };
        const error: unknown = await service
          .detect(body)
          .catch((e: unknown) => e);
        expect(fault).toHaveBeenCalled();
        expect(error).toBeInstanceOf(Error);
        if (!(error instanceof Error))
          throw new Error("Expected sanitized failure");
        expect(error.message).toBe("PII recognition failed");
        expect(error.cause).toBeUndefined();
        expect(JSON.stringify({ ...error, stack: error.stack })).not.toContain(
          sentinel
        );
        const [auditBeginMiddleware, auditEndMiddleware] = await Promise.all([
          applicationAuditBeginMiddleware(serviceName.PII_VALIDATOR, config),
          applicationAuditEndMiddleware(serviceName.PII_VALIDATOR, config),
        ]);
        const api = await currentCreateApp(
          service,
          { save: async () => undefined },
          {
            auditBeginMiddleware,
            auditEndMiddleware,
          }
        );
        const previousCalls = fault.mock.calls.length;
        const response = await authenticatedRequest(api).send(body);
        expect(fault.mock.calls.length).toBeGreaterThan(previousCalls);
        expect(response.status).toBe(
          constants.HTTP_STATUS_INTERNAL_SERVER_ERROR
        );
        expect(response.body).not.toHaveProperty("results");
        await assertPrivacyBoundary(response);
      } finally {
        fault.mockRestore();
        vi.doUnmock("../logCapture.js");
        vi.doUnmock("../auditCapture.js");
        vi.resetModules();
      }
    }
  );

  it("redacts an email candidate from production response, logs and audit", async () => {
    const api = await createPrivacyApp();
    const response = await authenticatedRequest(api).send({
      fields: [{ fieldId: "title", text: `Contatto: ${sentinel}@example.com` }],
    });

    expect(response.status).toBe(constants.HTTP_STATUS_OK);
    expect(response.body.results).toEqual([
      { fieldId: "title", detectedCategories: ["EMAIL_ADDRESS"] },
    ]);
    await assertPrivacyBoundary(response);
  });

  it("keeps storage failures and field IDs out of logs and audit", async () => {
    const secretText = "private-sample@example.com";
    const privateFieldId = "field-id-private-sentinel";
    const save = vi.fn(async () => {
      throw new Error(`S3 failure: ${secretText}, ${privateFieldId}`);
    });
    const api = await createPrivacyApp(
      {
        detect: async () => ({
          results: [
            { fieldId: privateFieldId, detectedCategories: ["EMAIL_ADDRESS"] },
          ],
        }),
      },
      { save }
    );
    const response = await authenticatedRequest(api).send({
      fields: [{ fieldId: privateFieldId, text: secretText }],
    });
    await new Promise<void>((resolve) => setImmediate(resolve));
    expect(response.status).toBe(200);
    expect(response.body.results[0].fieldId).toBe(privateFieldId);
    expect(save).toHaveBeenCalledWith({
      correlationId,
      fields: [{ text: secretText, detectedCategories: ["EMAIL_ADDRESS"] }],
    });
    const diagnostics = JSON.stringify([
      logCapture.entries,
      auditCapture.entries,
    ]);
    expect(diagnostics).toContain("STORAGE_FAILED");
    expect(diagnostics).not.toContain(secretText);
    expect(diagnostics).not.toContain(privateFieldId);
  });

  it("redacts the request text from production success logs and real audit payloads", async () => {
    const api = await createPrivacyApp();
    const response = await authenticatedRequest(api).send({
      fields: [{ fieldId: "title", text: sentinel }],
    });

    expect(response.status).toBe(constants.HTTP_STATUS_OK);
    await assertPrivacyBoundary(response);
  });

  it("redacts invalid request values from validation logs and real audit payloads", async () => {
    const api = await createPrivacyApp(successfulService);
    const response = await authenticatedRequest(api).send({
      fields: [{ fieldId: "title", text: [sentinel] }],
    });

    expect(response.status).toBe(constants.HTTP_STATUS_BAD_REQUEST);
    await assertPrivacyBoundary(response);
  });

  it.each([
    [
      "unknown nested key",
      { fields: [{ fieldId: "title", text: "", [sentinel]: true }] },
    ],
    [
      "unknown top-level key",
      { fields: [{ fieldId: "title", text: "" }], [sentinel]: true },
    ],
    [
      "duplicate field ID",
      {
        fields: [
          { fieldId: sentinel, text: "" },
          { fieldId: sentinel, text: "" },
        ],
      },
    ],
  ])("redacts %s from 400, logs and audit", async (_case, body) => {
    const api = await createPrivacyApp(successfulService);
    const response = await authenticatedRequest(api).send(body);
    expect(response.status).toBe(constants.HTTP_STATUS_BAD_REQUEST);
    await assertPrivacyBoundary(response);
  });

  it("redacts malformed service output with a sensitive field ID", async () => {
    const api = await createPrivacyApp({
      detect: async () => ({
        results: [{ fieldId: sentinel, detectedCategories: [] }],
      }),
    });
    const response = await authenticatedRequest(api).send({
      fields: [{ fieldId: "title", text: "" }],
    });
    expect(response.status).toBe(constants.HTTP_STATUS_INTERNAL_SERVER_ERROR);
    await assertPrivacyBoundary(response);
  });
});
