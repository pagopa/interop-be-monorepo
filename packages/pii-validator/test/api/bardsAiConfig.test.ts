import { afterEach, describe, expect, it, vi } from "vitest";

async function sessionOptions() {
  vi.resetModules();
  const { BARDS_AI_CONFIG } = await import("../../src/config/bardsAiConfig.js");
  return BARDS_AI_CONFIG.modelOptions.session_options;
}

afterEach(() => {
  vi.unstubAllEnvs();
  vi.resetModules();
});

describe("BardsAI session environment configuration", () => {
  it("preserves single-thread defaults when variables are absent", async () => {
    vi.stubEnv("BARDSAI_INTRA_OP_NUM_THREADS", undefined);
    vi.stubEnv("BARDSAI_INTER_OP_NUM_THREADS", undefined);
    expect(await sessionOptions()).toEqual({
      intraOpNumThreads: 1,
      interOpNumThreads: 1,
      logSeverityLevel: 4,
    });
  });

  it.each(["BARDSAI_INTRA_OP_NUM_THREADS", "BARDSAI_INTER_OP_NUM_THREADS"])(
    "rejects invalid values for %s",
    async (variable) => {
      for (const value of ["", " ", "0", "-1", "1.5", "invalid", "Infinity"]) {
        vi.stubEnv(variable, value);
        await expect(sessionOptions()).rejects.toThrow();
      }
    }
  );

  it("passes configured thread counts to model options with fixed severity", async () => {
    vi.stubEnv("BARDSAI_INTRA_OP_NUM_THREADS", "2");
    vi.stubEnv("BARDSAI_INTER_OP_NUM_THREADS", "3");

    expect(await sessionOptions()).toEqual({
      intraOpNumThreads: 2,
      interOpNumThreads: 3,
      logSeverityLevel: 4,
    });
  });
});
