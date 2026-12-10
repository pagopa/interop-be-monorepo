import { describe, expect, it } from "vitest";

import {
  DetectionRequest,
  parseDetectionResponse,
} from "../../src/model/contracts.js";
import { makePiiSuspects } from "../../src/services/piiSuspects.js";

describe("makePiiSuspects", () => {
  it("keeps only detected text and categories in batch order, without field IDs", () => {
    const request = DetectionRequest.parse({
      fields: [
        { fieldId: "first-sensitive-id", text: "first synthetic text" },
        { fieldId: "undetected-id", text: "neutral synthetic text" },
        { fieldId: "empty-id", text: "" },
        { fieldId: "last-sensitive-id", text: "last synthetic text" },
      ],
    });
    const response = parseDetectionResponse(request, {
      results: [
        {
          fieldId: "first-sensitive-id",
          detectedCategories: ["EMAIL_ADDRESS", "CREDIT_CARD"],
        },
        { fieldId: "undetected-id", detectedCategories: [] },
        { fieldId: "empty-id", detectedCategories: [] },
        { fieldId: "last-sensitive-id", detectedCategories: ["IT_IBAN_CODE"] },
      ],
    });

    expect(makePiiSuspects(request, response, "opaque-correlation-id")).toEqual(
      {
        correlationId: "opaque-correlation-id",
        fields: [
          {
            text: "first synthetic text",
            detectedCategories: ["EMAIL_ADDRESS", "CREDIT_CARD"],
          },
          { text: "last synthetic text", detectedCategories: ["IT_IBAN_CODE"] },
        ],
      }
    );
  });

  it("returns undefined when no field has detected categories", () => {
    const request = DetectionRequest.parse({
      fields: [
        { fieldId: "neutral-id", text: "neutral synthetic text" },
        { fieldId: "empty-id", text: "" },
      ],
    });
    const response = parseDetectionResponse(request, {
      results: [
        { fieldId: "neutral-id", detectedCategories: [] },
        { fieldId: "empty-id", detectedCategories: [] },
      ],
    });

    expect(
      makePiiSuspects(request, response, "opaque-correlation-id")
    ).toBeUndefined();
  });
});
