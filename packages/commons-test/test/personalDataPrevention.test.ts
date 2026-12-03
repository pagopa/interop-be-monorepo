import {
  createPersonalDataPrevention,
  genericLogger,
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
