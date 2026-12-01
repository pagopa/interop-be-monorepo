import { InternalError } from "pagopa-interop-models";
import { describe, expect, it, vi } from "vitest";

import { createPersonalDataPrevention } from "../src/index.js";

const request = { fields: [{ fieldId: "title", text: "Synthetic title" }] };
const context = {
  correlationId: "synthetic-correlation",
  token: "SYNTHETIC_TECHNICAL_TOKEN",
};

describe("reusable personal data prevention", () => {
  it("rejects a detected category without a configurable policy", async () => {
    const transport = vi.fn().mockResolvedValue({
      results: [{ fieldId: "title", detectedCategories: ["EMAIL_ADDRESS"] }],
    });
    const error = await createPersonalDataPrevention({ transport })
      .assertAllowed(request, context)
      .catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(InternalError);
    expect(error).toMatchObject({
      code: "PERSONAL_DATA_REJECTED",
      detail: "Personal data rejected",
      message: "Personal data rejected",
    });
  });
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
    await expect(
      createPersonalDataPrevention({ transport }).assertAllowed(input, context)
    ).resolves.toBeUndefined();
    expect(transport).toHaveBeenCalledExactlyOnceWith(input, context);
  });

  it("sanitizes transport exceptions without preserving payloads or causes", async () => {
    const sentinel = "SYNTHETIC_PRIVATE_EXCEPTION";
    const transport = vi.fn(async () => {
      throw Object.assign(new Error(sentinel, { cause: { token: sentinel } }), {
        text: sentinel,
      });
    });
    const error = await createPersonalDataPrevention({ transport })
      .assertAllowed(request, context)
      .catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(InternalError);
    expect(error).toMatchObject({
      code: "PERSONAL_DATA_PREVENTION_UNAVAILABLE",
      detail: "Personal data prevention unavailable",
      message: "Personal data prevention unavailable",
    });
    expect(error).not.toHaveProperty("cause");
    expect(
      JSON.stringify(Object.getOwnPropertyDescriptors(error))
    ).not.toContain(sentinel);
    expect(String(error)).not.toContain(sentinel);
  });
});
