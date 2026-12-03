import { InternalError } from "pagopa-interop-models";
import { describe, expect, it } from "vitest";

import { parseDetectionResponse } from "../../src/model/contracts.js";
import * as errors from "../../src/model/errors.js";
import { detectCategories } from "../../src/services/recognizers.js";

const sentinel = "synthetic-private-source@example.com";

function expectSanitizedError(
  operation: () => unknown,
  code: string,
  detail: string
) {
  let caught: unknown;
  try {
    operation();
  } catch (error) {
    caught = error;
  }
  expect(caught).toBeInstanceOf(InternalError);
  expect(caught).toMatchObject({ code, detail, message: detail });
  expect(caught).not.toHaveProperty("cause");
  expect(JSON.stringify(caught)).not.toContain(sentinel);
  expect((caught as Error).stack).not.toContain(sentinel);
}

describe("sanitized internal detection errors", () => {
  it("provides a fixed typed tokenization error without a raw cause", () => {
    expect(errors).toHaveProperty(
      "piiTokenizationFailed",
      expect.any(Function)
    );
    expectSanitizedError(
      () => {
        throw errors.piiTokenizationFailed();
      },
      "piiTokenizationFailed",
      "PII tokenization failed"
    );
  });

  it.each([
    { results: [{ fieldId: "field", detectedCategories: [sentinel] }] },
    { results: [] },
    { results: [{ fieldId: "wrong", detectedCategories: [] }] },
    { results: [{ fieldId: "field", detectedCategories: ["EMAIL_ADDRESS"] }] },
  ])(
    "rejects malformed or inconsistent output with a typed error %#",
    (output) => {
      expectSanitizedError(
        () =>
          parseDetectionResponse(
            { fields: [{ fieldId: "field", text: "" }] },
            output
          ),
        "invalidDetectionResponse",
        "Invalid detection response"
      );
    }
  );
  it.each(["invocation", "iteration", "checker"] as const)(
    "replaces a raw %s failure with a typed recognition error",
    (stage) => {
      const fail = (): never => {
        throw new Error(sentinel, { cause: new Error(sentinel) });
      };
      expectSanitizedError(
        () =>
          detectCategories(sentinel, [
            {
              extract:
                stage === "invocation"
                  ? fail
                  : function* () {
                      if (stage === "iteration") fail();
                      yield { text: sentinel, start: 0, end: sentinel.length };
                    },
              validators: [{ category: "EMAIL_ADDRESS", check: fail }],
            },
          ]),
        "piiRecognitionFailed",
        "PII recognition failed"
      );
    }
  );
});
