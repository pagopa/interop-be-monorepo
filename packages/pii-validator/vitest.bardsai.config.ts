import { defineConfig } from "vitest/config";

// Explicit opt-in: missing local assets fail; the normal API/auth runners exclude it.
export default defineConfig({
  test: {
    include: ["./test/smoke/bardsAi.test.ts"],
    testTimeout: 120000,
    hookTimeout: 120000,
    fileParallelism: false,
    pool: "forks",
    reporters: ["verbose"],
  },
});
