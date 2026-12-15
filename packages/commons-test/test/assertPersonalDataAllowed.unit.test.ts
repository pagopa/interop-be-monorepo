import {
  assertPersonalDataAllowed,
  FeatureFlagPersonalDataPreventionConfig,
  genericLogger,
  personalDataPreventionUnavailable,
  personalDataRejected,
  PersonalDataField,
  PersonalDataPrevention,
} from "pagopa-interop-commons";
import { ApiError, CorrelationId, unsafeBrandId } from "pagopa-interop-models";
import { describe, expect, it, Mock, vi } from "vitest";

const context = {
  correlationId: unsafeBrandId<CorrelationId>("synthetic-correlation"),
  logger: genericLogger,
};
const enabled = (): FeatureFlagPersonalDataPreventionConfig => ({
  featureFlagPersonalDataPrevention: true,
});
function prevention(
  assertAllowed: PersonalDataPrevention["assertAllowed"] = async () => undefined
): { assertAllowed: Mock<PersonalDataPrevention["assertAllowed"]> } {
  return { assertAllowed: vi.fn(assertAllowed) };
}

describe("assertPersonalDataAllowed", () => {
  it("does not call the validator when the feature flag is disabled", async () => {
    const personalDataPrevention = prevention();
    await assertPersonalDataAllowed(
      [{ fieldId: "title", text: "Synthetic title" }],
      {
        personalDataPrevention,
        config: { featureFlagPersonalDataPrevention: false },
      },
      context
    );
    expect(personalDataPrevention.assertAllowed).not.toHaveBeenCalled();
  });

  it("reads the feature flag at every call", async () => {
    const personalDataPrevention = prevention();
    const config = { featureFlagPersonalDataPrevention: false };
    const fields = [{ fieldId: "title", text: "Synthetic title" }];
    await assertPersonalDataAllowed(
      fields,
      { personalDataPrevention, config },
      context
    );
    config.featureFlagPersonalDataPrevention = true;
    await assertPersonalDataAllowed(
      fields,
      { personalDataPrevention, config },
      context
    );
    expect(personalDataPrevention.assertAllowed).toHaveBeenCalledTimes(1);
  });

  it.each<[string, PersonalDataField[]]>([
    ["no fields", []],
    ["only undefined texts", [{ fieldId: "title", text: undefined }]],
  ])("does not call the validator with %s", async (_label, fields) => {
    const personalDataPrevention = prevention();
    await assertPersonalDataAllowed(
      fields,
      { personalDataPrevention, config: enabled() },
      context
    );
    expect(personalDataPrevention.assertAllowed).not.toHaveBeenCalled();
  });

  it("sends only defined texts, in order, with the caller context", async () => {
    const personalDataPrevention = prevention();
    await assertPersonalDataAllowed(
      [
        { fieldId: "title", text: "Synthetic title" },
        { fieldId: "summary", text: undefined },
        { fieldId: "body", text: "" },
      ],
      { personalDataPrevention, config: enabled() },
      context
    );
    expect(personalDataPrevention.assertAllowed).toHaveBeenCalledWith(
      {
        fields: [
          { fieldId: "title", text: "Synthetic title" },
          { fieldId: "body", text: "" },
        ],
      },
      context
    );
  });

  it("translates a rejection into the personalDataRejected ApiError with field metadata", async () => {
    const violations = [
      { fieldId: "title", detectedCategories: ["EMAIL_ADDRESS"] },
      {
        fieldId: "body",
        detectedCategories: ["IT_FISCAL_CODE", "IT_PHONE_NUMBER"],
      },
    ];
    const personalDataPrevention = prevention(async () => {
      throw personalDataRejected({ violations });
    });
    const error = await assertPersonalDataAllowed(
      [
        { fieldId: "title", text: "SYNTHETIC_PRIVATE_TITLE" },
        { fieldId: "body", text: "SYNTHETIC_PRIVATE_BODY" },
      ],
      { personalDataPrevention, config: enabled() },
      context
    ).catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({
      code: "personalDataRejected",
      title: "Personal data rejected",
      detail: "The submitted text contains personal data",
      errors: violations.map((violation) => ({
        code: "personalDataRejected",
        detail: "The submitted text contains personal data",
        ...violation,
      })),
    });
    expect(JSON.stringify(error)).not.toContain("SYNTHETIC_PRIVATE");
  });

  it("translates a rejection without readable metadata into the generic ApiError", async () => {
    const personalDataPrevention = prevention(async () => {
      throw personalDataRejected();
    });
    const error = await assertPersonalDataAllowed(
      [{ fieldId: "title", text: "Synthetic title" }],
      { personalDataPrevention, config: enabled() },
      context
    ).catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({
      code: "personalDataRejected",
      errors: [
        {
          code: "personalDataRejected",
          detail: "The submitted text contains personal data",
        },
      ],
    });
    expect(JSON.stringify(error)).not.toMatch(/fieldId|detectedCategories/);
  });

  it("lets the operation proceed when the validator resolves (unavailable is handled upstream)", async () => {
    const personalDataPrevention = prevention();
    await expect(
      assertPersonalDataAllowed(
        [{ fieldId: "title", text: "Synthetic title" }],
        { personalDataPrevention, config: enabled() },
        context
      )
    ).resolves.toBeUndefined();
  });

  it.each([
    ["other internal errors", personalDataPreventionUnavailable()],
    ["generic errors", new Error("Synthetic failure")],
  ])("rethrows %s unchanged", async (_label, thrown) => {
    const personalDataPrevention = prevention(async () => {
      throw thrown;
    });
    await expect(
      assertPersonalDataAllowed(
        [{ fieldId: "title", text: "Synthetic title" }],
        { personalDataPrevention, config: enabled() },
        context
      )
    ).rejects.toBe(thrown);
  });
});
