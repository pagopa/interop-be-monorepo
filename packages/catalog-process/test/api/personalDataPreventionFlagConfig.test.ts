import { isFeatureFlagEnabled } from "pagopa-interop-commons";
import { afterEach, describe, expect, it, vi } from "vitest";

afterEach(() => {
  vi.unstubAllEnvs();
  vi.resetModules();
});

describe("Catalog personal data prevention feature flag", () => {
  it.each([
    [undefined, false],
    ["false", false],
    ["true", true],
  ] as const)("parses %s as %s", async (value, enabled) => {
    vi.stubEnv("FEATURE_FLAG_PERSONAL_DATA_PREVENTION", value);
    vi.resetModules();
    const { config } = await import("../../src/config/config.js");
    expect(config).toHaveProperty("featureFlagPersonalDataPrevention", enabled);
    expect(
      isFeatureFlagEnabled(config, "featureFlagPersonalDataPrevention")
    ).toBe(enabled);
  });

  it.each(["", "1", "TRUE", " true "])(
    "rejects invalid value %j",
    async (value) => {
      vi.stubEnv("FEATURE_FLAG_PERSONAL_DATA_PREVENTION", value);
      vi.resetModules();
      await expect(import("../../src/config/config.js")).rejects.toThrow();
    }
  );
});
