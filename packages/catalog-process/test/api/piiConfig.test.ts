import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

beforeEach(() => {
  vi.stubEnv("FEATURE_FLAG_PERSONAL_DATA_PREVENTION", "false");
});

const tokenEnv = {
  INTERNAL_JWT_KID: "test-kid",
  INTERNAL_JWT_SUBJECT: "test-subject",
  INTERNAL_JWT_ISSUER: "test-issuer",
  INTERNAL_JWT_AUDIENCE: "test-audience",
  INTERNAL_JWT_SECONDS_DURATION: "60",
};

afterEach(() => {
  vi.unstubAllEnvs();
  vi.resetModules();
});

describe("Catalog prevention startup configuration", () => {
  it.each([undefined, ""])(
    "rejects missing or empty validator URL %s",
    async (url) => {
      vi.stubEnv("PII_VALIDATOR_URL", url);
      for (const [key, value] of Object.entries(tokenEnv)) {
        vi.stubEnv(key, value);
      }
      vi.resetModules();
      await expect(import("../../src/config/config.js")).rejects.toThrow();
    }
  );
  it.each(Object.keys(tokenEnv))("rejects absent %s", async (missing) => {
    vi.stubEnv("PII_VALIDATOR_URL", "http://localhost:9999");
    for (const [key, value] of Object.entries(tokenEnv)) {
      vi.stubEnv(key, key === missing ? undefined : value);
    }
    vi.resetModules();
    await expect(import("../../src/config/config.js")).rejects.toThrow();
  });
  it("normalizes the validator endpoint using the shared configuration contract", async () => {
    vi.stubEnv("PII_VALIDATOR_URL", "http://localhost:9999///");
    for (const [key, value] of Object.entries(tokenEnv)) {
      vi.stubEnv(key, value);
    }
    vi.resetModules();
    const { config } = await import("../../src/config/config.js");
    expect(config.piiValidatorUrl).toBe("http://localhost:9999");
  });

  it.each(["http://localhost:9999", "https://validator.example.test"])(
    "accepts complete synthetic config %s",
    async (url) => {
      vi.stubEnv("PII_VALIDATOR_URL", url);
      for (const [key, value] of Object.entries(tokenEnv)) {
        vi.stubEnv(key, value);
      }
      vi.resetModules();
      const { config } = await import("../../src/config/config.js");
      expect(config).toMatchObject({ piiValidatorUrl: url, kid: "test-kid" });
    }
  );
});
