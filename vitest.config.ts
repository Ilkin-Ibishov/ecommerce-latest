import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    projects: [
      "artifacts/api-server/vitest.config.ts",
      "artifacts/api-server/vitest.config.env-test.ts",
      "artifacts/store/vitest.config.ts",
    ],
  },
});
