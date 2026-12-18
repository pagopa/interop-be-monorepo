import {
  createPersonalDataPrevention,
  genericLogger,
  readPersonalDataRejection,
  personalDataRejected,
  InteropInternalToken,
  InteropTokenGenerator,
  RefreshableInteropToken,
} from "pagopa-interop-commons";
import {
  CorrelationId,
  InternalError,
  unsafeBrandId,
} from "pagopa-interop-models";
import { afterEach, describe, expect, it, MockInstance, vi } from "vitest";

const request = { fields: [{ fieldId: "title", text: "Synthetic title" }] };
const warning =
  "Personal data prevention unavailable; proceeding with the operation";
const context = {
  correlationId: unsafeBrandId<CorrelationId>("synthetic-correlation"),
  logger: genericLogger,
};
function token(serialized = "SYNTHETIC_TECHNICAL_TOKEN"): InteropInternalToken {
  return {
    header: { alg: "RS256", use: "sig", typ: "at+jwt", kid: "synthetic" },
    payload: {
      iss: "synthetic",
      aud: ["synthetic"],
      sub: "synthetic",
      jti: "synthetic",
      iat: Date.now() / 1000,
      nbf: Date.now() / 1000,
      exp: Date.now() / 1000 + 60,
      role: "internal",
    },
    serialized,
  };
}
function manager(): {
  interopToken: RefreshableInteropToken;
  generate: MockInstance<InteropTokenGenerator["generateInternalToken"]>;
} {
  const generator = new InteropTokenGenerator({});
  const generate = vi
    .spyOn(generator, "generateInternalToken")
    .mockImplementation(async () => token());
  return { interopToken: new RefreshableInteropToken(generator), generate };
}
afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe("reusable personal data prevention", () => {
  // Policy belongs here; HTTP validation is covered by api-clients.
  it.each(
    [
      "EMAIL_ADDRESS",
      "IT_PHONE_NUMBER",
      "IT_FISCAL_CODE",
      "IT_VAT_CODE",
      "IT_IBAN_CODE",
      "CREDIT_CARD",
      "IT_CIE",
      "IT_DRIVER_LICENSE",
    ].flatMap((category) =>
      ["subject", "body"].map((fieldId) => ({ category, fieldId }))
    )
  )(
    "blocks $category on $fieldId without policy configuration",
    async ({ category, fieldId }) => {
      const input = {
        fields: [
          { fieldId: "subject", text: "SYNTHETIC_PRIVATE_SUBJECT" },
          { fieldId: "body", text: "SYNTHETIC_PRIVATE_BODY" },
        ],
      };
      const transport = vi.fn().mockResolvedValue({
        results: input.fields.map((field) => ({
          fieldId: field.fieldId,
          detectedCategories: field.fieldId === fieldId ? [category] : [],
        })),
      });
      const warn = vi.spyOn(context.logger, "warn");
      const error = await createPersonalDataPrevention({
        transport,
        ...manager(),
      })
        .assertAllowed(input, context)
        .catch((caught: unknown) => caught);
      expect(error).toBeInstanceOf(InternalError);
      expect(error).toMatchObject({
        code: "PERSONAL_DATA_REJECTED",
        detail: "Personal data rejected",
        message: "Personal data rejected",
      });
      expect(error).not.toHaveProperty("cause");
      expect(
        JSON.stringify(Object.getOwnPropertyDescriptors(error))
      ).not.toContain("SYNTHETIC_");
      expect(warn).not.toHaveBeenCalled();
    }
  );
  it("allows a neutral second context and forwards the batch, token and correlation", async () => {
    const input = {
      fields: [
        { fieldId: "subject", text: "Synthetic subject" },
        { fieldId: "body", text: "" },
      ],
    };
    const transport = vi.fn().mockResolvedValue({
      results: input.fields.map(({ fieldId }) => ({
        fieldId,
        detectedCategories: [],
      })),
    });
    const warn = vi.spyOn(context.logger, "warn");
    await expect(
      createPersonalDataPrevention({ transport, ...manager() }).assertAllowed(
        input,
        context
      )
    ).resolves.toBeUndefined();
    expect(transport).toHaveBeenCalledExactlyOnceWith(input, {
      correlationId: context.correlationId,
      token: "SYNTHETIC_TECHNICAL_TOKEN",
    });
    expect(warn).not.toHaveBeenCalled();
  });
  it("sanitizes transport exceptions without preserving payloads or causes", async () => {
    const sentinel = "SYNTHETIC_PRIVATE_EXCEPTION";
    const transport = vi.fn(async () => {
      throw Object.assign(new Error(sentinel, { cause: { token: sentinel } }), {
        text: sentinel,
      });
    });
    const warn = vi.spyOn(context.logger, "warn");
    await expect(
      createPersonalDataPrevention({ transport, ...manager() }).assertAllowed(
        request,
        context
      )
    ).resolves.toBeUndefined();
    expect(warn).toHaveBeenCalledExactlyOnceWith(warning);
    expect(JSON.stringify(warn.mock.calls)).not.toContain(sentinel);
  });
  it("acquires lazily, caches a valid token and refreshes through the real manager", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-01-01T00:00:00Z"));
    const { interopToken, generate } = manager();
    generate
      .mockImplementationOnce(async () => token("SYNTHETIC_FIRST_TOKEN"))
      .mockImplementationOnce(async () => token("SYNTHETIC_REFRESHED_TOKEN"));
    const transport = vi.fn().mockResolvedValue({
      results: [{ fieldId: "title", detectedCategories: [] }],
    });
    const prevention = createPersonalDataPrevention({
      transport,
      interopToken,
    });
    expect(generate).not.toHaveBeenCalled();
    await prevention.assertAllowed(request, context);
    await prevention.assertAllowed(request, context);
    expect(generate).toHaveBeenCalledTimes(1);
    expect(transport).toHaveBeenNthCalledWith(2, request, {
      correlationId: context.correlationId,
      token: "SYNTHETIC_FIRST_TOKEN",
    });
    vi.advanceTimersByTime(31000);
    await prevention.assertAllowed(request, context);
    expect(generate).toHaveBeenCalledTimes(2);
    expect(transport).toHaveBeenNthCalledWith(3, request, {
      correlationId: context.correlationId,
      token: "SYNTHETIC_REFRESHED_TOKEN",
    });
  });
  it("bypasses unreadable technical results with one sanitized warning", async () => {
    const transport = vi.fn().mockResolvedValue({
      get results(): never {
        throw new Error("SYNTHETIC_PRIVATE_RESULT");
      },
    });
    const warn = vi.spyOn(context.logger, "warn");
    await expect(
      createPersonalDataPrevention({ transport, ...manager() }).assertAllowed(
        request,
        context
      )
    ).resolves.toBeUndefined();
    expect(warn).toHaveBeenCalledExactlyOnceWith(warning);
  });
  it("bypasses token failure without invoking the transport", async () => {
    const { interopToken, generate } = manager();
    generate.mockRejectedValue(new Error("SYNTHETIC_PRIVATE_TOKEN_FAILURE"));
    const transport = vi.fn();
    const warn = vi.spyOn(context.logger, "warn");
    const prevention = createPersonalDataPrevention({
      transport,
      interopToken,
    });
    expect(generate).not.toHaveBeenCalled();
    await expect(
      prevention.assertAllowed(request, context)
    ).resolves.toBeUndefined();
    expect(generate).toHaveBeenCalledTimes(1);
    expect(transport).not.toHaveBeenCalled();
    expect(warn).toHaveBeenCalledExactlyOnceWith(warning);
  });
});

describe("safe rejection metadata reader", () => {
  it("projects valid metadata and copies categories in stable order", () => {
    expect(typeof readPersonalDataRejection).toBe("function");
    const categories = ["IT_PHONE_NUMBER", "EMAIL_ADDRESS"];
    const payload = {
      violations: [
        { fieldId: "subject", detectedCategories: categories, text: "PRIVATE" },
        { fieldId: "body", detectedCategories: ["IT_CIE"] },
      ],
      token: "PRIVATE",
      cause: new Error("PRIVATE"),
    };
    const result = readPersonalDataRejection(payload);
    expect(result).toEqual({
      violations: [
        { fieldId: "subject", detectedCategories: categories },
        { fieldId: "body", detectedCategories: ["IT_CIE"] },
      ],
    });
    expect(result?.violations).not.toBe(payload.violations);
    expect(result?.violations[0]).not.toBe(payload.violations[0]);
    expect(result?.violations[0].detectedCategories).not.toBe(categories);
    categories.push("CHANGED");
    expect(result?.violations[0].detectedCategories).toEqual([
      "IT_PHONE_NUMBER",
      "EMAIL_ADDRESS",
    ]);
  });
});

describe("untrusted rejection metadata", () => {
  it.each(["FUTURE_CATEGORY", "PHONE_NUMBER", ""])(
    "drops the entire enrichment for unknown category %j but keeps rejection blocking",
    async (category) => {
      const violations = [
        { fieldId: "subject", detectedCategories: ["EMAIL_ADDRESS"] },
        { fieldId: "body", detectedCategories: ["IT_CIE", category] },
      ];
      expect(readPersonalDataRejection({ violations })).toBeUndefined();
      expect(personalDataRejected({ violations })).not.toHaveProperty(
        "violations"
      );
      const warn = vi.spyOn(context.logger, "warn");
      const error = await createPersonalDataPrevention({
        transport: vi.fn().mockResolvedValue({ results: violations }),
        ...manager(),
      })
        .assertAllowed(request, context)
        .catch((caught: unknown) => caught);
      expect(error).toBeInstanceOf(InternalError);
      expect(error).toMatchObject({
        code: "PERSONAL_DATA_REJECTED",
        detail: "Personal data rejected",
      });
      expect(error).not.toHaveProperty("violations");
      expect(warn).not.toHaveBeenCalled();
    }
  );
  it.each([
    undefined,
    null,
    {},
    { violations: [] },
    { violations: [{ fieldId: "", detectedCategories: ["EMAIL_ADDRESS"] }] },
    { violations: [{ fieldId: "subject", detectedCategories: [] }] },
    { violations: [{ fieldId: 1, detectedCategories: [1] }] },
  ])("returns no metadata for invalid payload %#", (payload) => {
    expect(readPersonalDataRejection(payload)).toBeUndefined();
  });
  it.each(["violations", "fieldId", "detectedCategories", "category", "proxy"])(
    "does not leak throwing %s access",
    (property) => {
      const categories = ["EMAIL_ADDRESS"];
      const violation = { fieldId: "subject", detectedCategories: categories };
      const payload = { violations: [violation] };
      const fail = (): never => {
        throw new Error("PRIVATE_GETTER");
      };
      if (property === "proxy") {
        expect(
          readPersonalDataRejection(new Proxy({}, { get: fail }))
        ).toBeUndefined();
      } else {
        Object.defineProperty(
          property === "violations"
            ? payload
            : property === "category"
              ? categories
              : violation,
          property === "category" ? "0" : property,
          { get: fail }
        );
        expect(readPersonalDataRejection(payload)).toBeUndefined();
      }
    }
  );
});

describe("structured rejection factory", () => {
  it("retains only validated copied metadata on a fresh InternalError", () => {
    const payload = {
      violations: [
        {
          fieldId: "subject",
          detectedCategories: ["EMAIL_ADDRESS"],
          text: "PRIVATE",
        },
      ],
      token: "PRIVATE",
    };
    const error = personalDataRejected(payload);
    expect(Object.getPrototypeOf(error)).toBe(InternalError.prototype);
    expect(readPersonalDataRejection(error)).toEqual({
      violations: [
        { fieldId: "subject", detectedCategories: ["EMAIL_ADDRESS"] },
      ],
    });
    payload.violations[0].detectedCategories.push("CHANGED");
    expect(
      readPersonalDataRejection(error)?.violations[0].detectedCategories
    ).toEqual(["EMAIL_ADDRESS"]);
    expect(
      JSON.stringify(Object.getOwnPropertyDescriptors(error))
    ).not.toContain("PRIVATE");
  });
  it.each([
    undefined,
    {},
    { violations: [] },
    {
      get violations(): never {
        throw new Error("PRIVATE");
      },
    },
  ])("uses the generic sanitized fallback %#", (payload) => {
    const error = personalDataRejected(payload);
    expect(error).toBeInstanceOf(InternalError);
    expect(error).toMatchObject({
      code: "PERSONAL_DATA_REJECTED",
      detail: "Personal data rejected",
      message: "Personal data rejected",
    });
    expect(error).not.toHaveProperty("violations");
    expect(error).not.toHaveProperty("cause");
  });
});

describe("structured capability rejection", () => {
  it("blocks a neutral subject/body batch with ordered copied metadata", async () => {
    const categories = ["IT_PHONE_NUMBER", "EMAIL_ADDRESS"];
    const response = {
      results: [
        { fieldId: "subject", detectedCategories: ["IT_CIE"] },
        { fieldId: "summary", detectedCategories: [] },
        { fieldId: "body", detectedCategories: categories },
      ],
    };
    const input = {
      fields: response.results.map(({ fieldId }) => ({
        fieldId,
        text: "PRIVATE_TEXT",
      })),
    };
    const warn = vi.spyOn(context.logger, "warn");
    const error = await createPersonalDataPrevention({
      transport: vi.fn().mockResolvedValue(response),
      ...manager(),
    })
      .assertAllowed(input, context)
      .catch((caught: unknown) => caught);
    expect(readPersonalDataRejection(error)).toEqual({
      violations: [response.results[0], response.results[2]],
    });
    categories.push("CHANGED");
    expect(
      readPersonalDataRejection(error)?.violations[1].detectedCategories
    ).toEqual(["IT_PHONE_NUMBER", "EMAIL_ADDRESS"]);
    expect(warn).not.toHaveBeenCalled();
  });
});

describe("recognized rejection fallback", () => {
  it.each(["fieldId", "detectedCategories", "category", "invalid"])(
    "keeps recognized PII blocking when %s enrichment fails",
    async (property) => {
      let reads = 0;
      const categories = ["EMAIL_ADDRESS"];
      const result = { fieldId: "subject", detectedCategories: categories };
      if (property === "invalid") {
        result.fieldId = "";
      } else if (property === "category") {
        Object.defineProperty(categories, "0", {
          get: () => {
            throw new Error("PRIVATE");
          },
        });
      } else {
        Object.defineProperty(result, property, {
          get: () => {
            if (property === "detectedCategories" && reads++ === 0) {
              return categories;
            }
            throw new Error("PRIVATE");
          },
        });
      }
      const warn = vi.spyOn(context.logger, "warn");
      const error = await createPersonalDataPrevention({
        transport: vi.fn().mockResolvedValue({ results: [result] }),
        ...manager(),
      })
        .assertAllowed(request, context)
        .catch((caught: unknown) => caught);
      expect(error).toBeInstanceOf(InternalError);
      expect(error).toMatchObject({
        code: "PERSONAL_DATA_REJECTED",
        message: "Personal data rejected",
      });
      expect(error).not.toHaveProperty("violations");
      expect(error).not.toHaveProperty("cause");
      expect(
        JSON.stringify(Object.getOwnPropertyDescriptors(error))
      ).not.toContain("PRIVATE");
      expect(warn).not.toHaveBeenCalled();
    }
  );
  it("fails open on malformed category lists before recognizing a rejection", async () => {
    const warn = vi.spyOn(context.logger, "warn");
    await expect(
      createPersonalDataPrevention({
        transport: vi.fn().mockResolvedValue({
          results: [
            { fieldId: "subject", detectedCategories: "EMAIL_ADDRESS" },
          ],
        }),
        ...manager(),
      }).assertAllowed(request, context)
    ).resolves.toBeUndefined();
    expect(warn).toHaveBeenCalledExactlyOnceWith(warning);
  });
});
