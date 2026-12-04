import { describe, expect, it } from "vitest";

import {
  bffApi,
  catalogApi,
  m2mGatewayApi,
  m2mGatewayApiV3,
} from "../src/index.js";

const legacyError = {
  code: "001-0078",
  detail: "Personal data detected",
};

const problemError = {
  ...legacyError,
  fieldId: "description",
  detectedCategories: ["EMAIL_ADDRESS"],
};

const toProblem = (error: unknown) => ({
  type: "about:blank",
  status: 400,
  title: "Bad Request",
  errors: [error],
});

const metadataCases: Array<[string, unknown]> = [
  ["field only", { ...legacyError, fieldId: "description" }],
  [
    "categories only",
    { ...legacyError, detectedCategories: ["EMAIL_ADDRESS"] },
  ],
  ["field and categories", problemError],
];

describe.each([
  ["Catalog", catalogApi],
  ["BFF", bffApi],
  ["M2M v2", m2mGatewayApi],
  ["M2M v3", m2mGatewayApiV3],
])("%s generated ProblemError legacy compatibility", (_name, api) => {
  it("accepts the legacy payload without adding defaults", () => {
    expect(api.ProblemError.parse(legacyError)).toEqual(legacyError);
  });

  it.each([
    ["extra property", { ...legacyError, text: "SYNTHETIC_PRIVATE_TEXT" }],
    ["missing code", { detail: legacyError.detail }],
    ["missing detail", { code: legacyError.code }],
    ["numeric code", { ...legacyError, code: 12345678 }],
    ["numeric detail", { ...legacyError, detail: 1 }],
    ["short code", { ...legacyError, code: "001-078" }],
    ["long code", { ...legacyError, code: "001-00789" }],
    ["invalid code pattern", { ...legacyError, code: "abc-defg" }],
    [
      "detail beyond pattern limit",
      { ...legacyError, detail: "x".repeat(1025) },
    ],
  ])("rejects %s", (_case, payload) => {
    expect(api.ProblemError.safeParse(payload).success).toBe(false);
  });

  it("preserves the legacy error through a serialized Problem roundtrip", () => {
    const problem = toProblem(legacyError);
    const parsed = api.Problem.parse(JSON.parse(JSON.stringify(problem)));
    expect(parsed).toEqual(problem);
    expect(JSON.parse(JSON.stringify(parsed))).toEqual(problem);
  });
});

describe.each([["Catalog", catalogApi]])(
  "%s generated ProblemError metadata",
  (_name, api) => {
    it.each([
      ...metadataCases,
      ["empty categories", { ...legacyError, detectedCategories: [] }],
      [
        "future category",
        { ...problemError, detectedCategories: ["FUTURE_CATEGORY"] },
      ],
      [
        "duplicate categories",
        {
          ...problemError,
          detectedCategories: ["EMAIL_ADDRESS", "EMAIL_ADDRESS"],
        },
      ],
      ["empty field identifier", { ...legacyError, fieldId: "" }],
    ])("preserves %s without adding defaults", (_case, payload) => {
      expect(api.ProblemError.parse(payload)).toEqual(payload);
    });

    it.each([
      ["numeric field", { ...problemError, fieldId: 1 }],
      ["null field", { ...problemError, fieldId: null }],
      [
        "string categories",
        { ...problemError, detectedCategories: "EMAIL_ADDRESS" },
      ],
      ["null categories", { ...problemError, detectedCategories: null }],
      ["numeric category", { ...problemError, detectedCategories: [1] }],
      ["null category", { ...problemError, detectedCategories: [null] }],
      ["object category", { ...problemError, detectedCategories: [{}] }],
      ["extra property", { ...problemError, text: "SYNTHETIC_PRIVATE_TEXT" }],
    ])("rejects %s", (_case, payload) => {
      expect(api.ProblemError.safeParse(payload).success).toBe(false);
    });

    it.each(metadataCases)(
      "preserves %s through a serialized Problem roundtrip",
      (_case, error) => {
        const problem = toProblem(error);
        const parsed = api.Problem.parse(JSON.parse(JSON.stringify(problem)));
        expect(parsed).toEqual(problem);
        expect(JSON.parse(JSON.stringify(parsed))).toEqual(problem);
      }
    );
  }
);

describe.each([
  ["BFF", bffApi],
  ["M2M v2", m2mGatewayApi],
  ["M2M v3", m2mGatewayApiV3],
])("%s generated public ProblemError", (_name, api) => {
  it.each(metadataCases)(
    "rejects internal metadata: %s",
    (_case, payload) => {
      expect(api.ProblemError.safeParse(payload).success).toBe(false);
    }
  );

  it.each(metadataCases)(
    "rejects internal metadata in a serialized Problem: %s",
    (_case, error) => {
      const problem = toProblem(error);
      expect(
        api.Problem.safeParse(JSON.parse(JSON.stringify(problem))).success
      ).toBe(false);
    }
  );
});
