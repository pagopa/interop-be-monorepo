import { defineConfig } from "vitest/config";

// Unit tests are pure and need no containers. Integration tests start the
// readmodel and contact DB containers (Docker required).
export default defineConfig({
  test: {
    fileParallelism: false,
    pool: "forks",
    reporters: ["verbose"],
    testTimeout: 60000,
    hookTimeout: 60000,
    projects: [
      {
        extends: true,
        test: {
          name: "unit",
          include: ["test/**/*.test.ts"],
          exclude: ["test/**/*.integration.test.ts"],
        },
      },
      {
        extends: true,
        test: {
          name: "integration",
          include: ["test/**/*.integration.test.ts"],
          globalSetup: ["./test/vitestGlobalSetup.ts"],
        },
      },
    ],
  },
});
