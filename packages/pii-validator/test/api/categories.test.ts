import { piiValidatorApi } from "pagopa-interop-api-clients";
import { PiiCategory, piiCategories } from "pagopa-interop-commons";
import { describe, expect, it } from "vitest";

import { DetectionResponse } from "../../src/model/contracts.js";
import { detectCategories } from "../../src/services/recognizers.js";

const categories = [
  "EMAIL_ADDRESS",
  "IT_FISCAL_CODE",
  "IT_VAT_CODE",
  "IT_IBAN_CODE",
  "CREDIT_CARD",
  "IT_PHONE_NUMBER",
  "IT_CIE",
  "IT_DRIVER_LICENSE",
  "PERSON_NAME",
];

describe("approved category vocabulary", () => {
  it("keeps the service and generated API vocabulary aligned", () => {
    expect(piiCategories).toEqual(categories);
    expect(piiValidatorApi.PiiCategory.options).toEqual(categories);
  });

  it("exposes named category values with the approved order and parsing", () => {
    expect(PiiCategory.options).toEqual(categories);
    expect(Object.values(PiiCategory.enum)).toEqual(categories);
    expect(PiiCategory.enum.EMAIL_ADDRESS).toBe("EMAIL_ADDRESS");
    expect(categories.map((category) => PiiCategory.parse(category))).toEqual(
      categories
    );
    expect(
      categories.map((category) => piiValidatorApi.PiiCategory.parse(category))
    ).toEqual(categories);
  });

  it("returns the approved names from the real recognizers", () => {
    expect(
      detectCategories("IT60X0542811101000000123456; +39 3494096457")
    ).toEqual(["IT_IBAN_CODE", "IT_PHONE_NUMBER"]);
  });

  it.each(["IBAN_CODE", "PHONE_NUMBER", "IT_IDENTITY_CARD", "FUTURE_CATEGORY"])(
    "rejects the retired or unknown name %s in batch results",
    (category) => {
      const response = {
        results: [{ fieldId: "example", detectedCategories: [category] }],
      };
      expect(DetectionResponse.safeParse(response).success).toBe(false);
      expect(PiiCategory.safeParse(category).success).toBe(false);
      expect(piiValidatorApi.PiiCategory.safeParse(category).success).toBe(
        false
      );
    }
  );

  it("preserves batch arrays and the active document vocabulary", () => {
    const response = {
      results: [{ fieldId: "example", detectedCategories: ["IT_CIE"] }],
    };
    expect(DetectionResponse.safeParse(response).success).toBe(true);
    expect(piiValidatorApi.DetectionResponse.safeParse(response).success).toBe(
      true
    );
    expect(detectCategories("CA12345AA U1B123456C")).toEqual([
      "IT_CIE",
      "IT_DRIVER_LICENSE",
    ]);
  });
});
