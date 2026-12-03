import { AxiosError, AxiosHeaders } from "axios";
import { PiiCategory } from "pagopa-interop-commons";
import { describe, expect, it } from "vitest";

import { toCatalogPersonalDataRejectionProblem } from "../src/index.js";

const fields = new Map([
  ["description", "description"],
  ["synthetic", "publicSynthetic"],
]);
const item = {
  code: "001-0079",
  detail: "Technical Catalog item detail",
  fieldId: "description",
  detectedCategories: ["EMAIL_ADDRESS"],
};
const body = {
  type: "about:blank",
  status: 400,
  title: "Technical Catalog title",
  detail: "Technical Catalog detail",
  correlationId: "catalog-correlation",
  errors: [item],
};
function upstream(data: unknown = body, status = 400): AxiosError {
  const config = { headers: new AxiosHeaders() };
  return new AxiosError("PRIVATE_CAUSE", undefined, config, undefined, {
    data,
    status,
    statusText: "Failure",
    headers: {},
    config,
  });
}
function project(
  error: unknown,
  mapping = fields
): ReturnType<typeof toCatalogPersonalDataRejectionProblem> {
  return toCatalogPersonalDataRejectionProblem(error, mapping, item.code);
}
const base = {
  ...body,
  errors: [{ code: item.code, detail: item.detail }],
};

describe("Catalog personal data rejection public projection", () => {
  it.each(PiiCategory.options)(
    "emits the current category %s without reflecting extra properties",
    (category) => {
      const result = project(
        upstream({
          ...body,
          unsafe: "PRIVATE_EXTRA",
          errors: [
            {
              ...item,
              detectedCategories: [category],
              snippet: "PRIVATE_EXTRA",
            },
          ],
        })
      );
      expect(result?.error).toEqual({
        isAxiosError: true,
        response: { status: 400, data: base },
      });
      expect(result?.errors).toEqual([
        {
          code: item.code,
          fieldId: "description",
          detectedCategories: [category],
          detail: `The field "description" contains personal data: ${category}. Remove this information and retry.`,
        },
      ]);
      expect(JSON.stringify(result)).not.toContain("PRIVATE_");
    }
  );

  it("projects singleton legacy technical fields for the ordinary builder", () => {
    expect(project(upstream(base))).toEqual({
      error: { isAxiosError: true, response: { status: 400, data: base } },
    });
  });

  it("defensively leaves the entire otherwise valid group unenriched for an unknown category", () => {
    const data = {
      ...body,
      errors: [
        item,
        {
          ...item,
          fieldId: "synthetic",
          detectedCategories: ["UNKNOWN_CATEGORY"],
        },
      ],
    };
    expect(project(upstream(data))).toEqual({
      error: {
        isAxiosError: true,
        response: {
          status: 400,
          data: { ...base, errors: [base.errors[0], base.errors[0]] },
        },
      },
    });
  });

  it.each([
    ["partial pair", { ...item, fieldId: undefined }],
    ["missing categories", { ...item, detectedCategories: undefined }],
    ["empty categories", { ...item, detectedCategories: [] }],
    ["wrong category", { ...item, detectedCategories: [1] }],
    ["empty category", { ...item, detectedCategories: [""] }],
    ["unmapped field", { ...item, fieldId: "PRIVATE_FIELD" }],
    ["mixed code", { ...item, code: "001-0001" }],
    ["mixed legacy", { code: item.code, detail: item.detail }],
  ])(
    "projects the entire base group without metadata enrichment: %s",
    (_case, sibling) => {
      const data = {
        ...body,
        unsafe: "PRIVATE_EXTRA",
        errors: [item, sibling],
      };
      const original = structuredClone(data);
      expect(project(upstream(data))).toEqual({
        error: {
          isAxiosError: true,
          response: {
            status: 400,
            data: {
              ...base,
              errors: [
                base.errors[0],
                { code: sibling.code, detail: sibling.detail },
              ],
            },
          },
        },
      });
      expect(data).toEqual(original);
    }
  );

  it("projects multiple legacy items for ordinary mapping", () => {
    const data = { ...base, errors: [base.errors[0], base.errors[0]] };
    expect(project(upstream(data))).toEqual({
      error: { isAxiosError: true, response: { status: 400, data } },
    });
  });

  it.each([
    undefined,
    null,
    new Error("ordinary"),
    upstream(
      { ...base, errors: [{ code: "001-0001", detail: "ordinary" }] },
      409
    ),
  ])("leaves unrelated errors to the ordinary builder (%#)", (error) => {
    expect(project(error)).toBeUndefined();
  });

  it.each(["fieldId", "detectedCategories"])(
    "does not let a throwing metadata getter invalidate the base: %s",
    (property) => {
      const rejection = { ...item };
      Object.defineProperty(rejection, property, {
        get: () => {
          throw new Error("PRIVATE_GETTER");
        },
      });
      expect(project(upstream({ ...body, errors: [rejection] }))).toEqual({
        error: { isAxiosError: true, response: { status: 400, data: base } },
      });
    }
  );

  it("never forwards an unreadable base getter", () => {
    const data = { ...body };
    Object.defineProperty(data, "title", {
      get: () => {
        throw new Error("PRIVATE_GETTER");
      },
    });
    expect(() => project(upstream(data))).toThrowError(
      "Invalid Catalog personal data rejection"
    );
  });

  it.each([
    [400, 409],
    [409, 400],
  ])(
    "preserves transport %s and body %s separately for ordinary status policy",
    (httpStatus, status) => {
      expect(project(upstream({ ...body, status }, httpStatus))).toEqual({
        error: {
          isAxiosError: true,
          response: { status: httpStatus, data: { ...base, status } },
        },
      });
    }
  );

  it("leaves invalid base validation to the ordinary builder on an allowlisted object", () => {
    expect(
      project(upstream({ ...body, title: 123, unsafe: "PRIVATE_EXTRA" }))
    ).toEqual({
      error: {
        isAxiosError: true,
        response: { status: 400, data: { ...base, title: 123 } },
      },
    });
  });

  it("groups repeated fields and canonicalizes categories with a synthetic multi-field mapping", () => {
    const data = {
      ...body,
      private: "PRIVATE_EXTRA",
      errors: [
        {
          ...item,
          detectedCategories: [
            "IT_FISCAL_CODE",
            "EMAIL_ADDRESS",
            "EMAIL_ADDRESS",
          ],
          snippet: "PRIVATE_SNIPPET",
          offset: 1,
          confidence: 0.9,
        },
        { ...item, fieldId: "synthetic", detectedCategories: ["IT_IBAN_CODE"] },
        { ...item, detectedCategories: ["IT_PHONE_NUMBER", "EMAIL_ADDRESS"] },
      ],
    };
    const original = structuredClone(data);
    expect(project(upstream(data))).toEqual({
      error: {
        isAxiosError: true,
        response: {
          status: 400,
          data: {
            ...base,
            errors: [base.errors[0], base.errors[0], base.errors[0]],
          },
        },
      },
      errors: [
        {
          code: item.code,
          fieldId: "description",
          detectedCategories: [
            "EMAIL_ADDRESS",
            "IT_FISCAL_CODE",
            "IT_PHONE_NUMBER",
          ],
          detail:
            'The field "description" contains personal data: EMAIL_ADDRESS, IT_FISCAL_CODE, IT_PHONE_NUMBER. Remove this information and retry.',
        },
        {
          code: item.code,
          fieldId: "publicSynthetic",
          detectedCategories: ["IT_IBAN_CODE"],
          detail:
            'The field "publicSynthetic" contains personal data: IT_IBAN_CODE. Remove this information and retry.',
        },
      ],
    });
    expect(data).toEqual(original);
  });
});
