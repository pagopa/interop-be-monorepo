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
  detail: "PRIVATE_UPSTREAM_DETAIL",
  fieldId: "description",
  detectedCategories: ["EMAIL_ADDRESS"],
};
const body = {
  type: "about:blank",
  status: 400,
  title: "PRIVATE_UPSTREAM_TITLE",
  detail: "PRIVATE_UPSTREAM_DETAIL",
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

describe("Catalog personal data rejection public projection", () => {
  it.each(PiiCategory.options)(
    "emits the current category %s without reflecting upstream prose",
    (category) => {
      const result = toCatalogPersonalDataRejectionProblem(
        upstream({
          ...body,
          errors: [{ ...item, detectedCategories: [category] }],
        }),
        fields
      );
      expect(result?.errors).toEqual([
        {
          code: "001-0079",
          fieldId: "description",
          detectedCategories: [category],
          detail: `The field "description" contains personal data: ${category}. Remove this information and retry.`,
        },
      ]);
      expect(JSON.stringify(result)).not.toContain("PRIVATE_");
    }
  );

  it("retains the singleton legacy rejection with trusted copy", () => {
    expect(
      toCatalogPersonalDataRejectionProblem(
        upstream({
          ...body,
          errors: [{ code: item.code, detail: item.detail }],
        }),
        fields
      )
    ).toEqual({
      type: "about:blank",
      status: 400,
      title: "Personal data rejected",
      detail: "The description contains personal data",
      correlationId: "catalog-correlation",
      errors: [
        { code: "001-0079", detail: "The description contains personal data" },
      ],
    });
  });

  it("defensively degrades the entire otherwise valid group for an unknown category", () => {
    const result = toCatalogPersonalDataRejectionProblem(
      upstream({
        ...body,
        errors: [
          item,
          {
            ...item,
            fieldId: "synthetic",
            detectedCategories: ["UNKNOWN_CATEGORY"],
          },
        ],
      }),
      fields
    );
    expect(result).toEqual({
      type: "about:blank",
      status: 400,
      title: "Personal data rejected",
      detail: "The description contains personal data",
      correlationId: "catalog-correlation",
      errors: [
        { code: "001-0079", detail: "The description contains personal data" },
      ],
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
  ])("rejects the entire group before fallback: %s", (_case, sibling) => {
    const data = {
      ...body,
      errors: [{ ...item, detectedCategories: ["UNKNOWN_CATEGORY"] }, sibling],
    };
    const original = structuredClone(data);
    expect(() =>
      toCatalogPersonalDataRejectionProblem(upstream(data), fields)
    ).toThrowError("Invalid Catalog personal data rejection");
    expect(data).toEqual(original);
  });

  it("rejects multiple legacy items", () => {
    const legacy = { code: item.code, detail: item.detail };
    expect(() =>
      toCatalogPersonalDataRejectionProblem(
        upstream({ ...body, errors: [legacy, legacy] }),
        fields
      )
    ).toThrowError("Invalid Catalog personal data rejection");
  });

  it.each([
    undefined,
    null,
    new Error("ordinary"),
    upstream(
      { ...body, errors: [{ code: "001-0001", detail: "ordinary" }] },
      409
    ),
  ])("leaves unrelated errors to the ordinary builder (%#)", (error) => {
    expect(
      toCatalogPersonalDataRejectionProblem(error, fields)
    ).toBeUndefined();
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
    expect(
      toCatalogPersonalDataRejectionProblem(upstream(data), fields)
    ).toEqual({
      type: "about:blank",
      status: 400,
      title: "Personal data rejected",
      detail: "The description contains personal data",
      correlationId: "catalog-correlation",
      errors: [
        {
          code: "001-0079",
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
          code: "001-0079",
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
