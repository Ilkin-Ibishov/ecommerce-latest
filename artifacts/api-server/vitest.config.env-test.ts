import { defineConfig } from "vitest/config";

/**
 * Dedicated config for the env-validation property test.
 * Does NOT include setup.ts (which validates env vars and would throw
 * before the test can exercise the validation logic in isolation).
 */
export default defineConfig({
  test: {
    name: "env-validation",
    root: import.meta.dirname,
    include: ["tests/env-validation.test.ts", "tests/unit/**/*.test.ts"],
    environment: "node",
    // Unit tests reuse fake tokens across cases; auth-cache.test.ts turns the cache on itself.
    env: { AUTH_CACHE_TTL_MS: "0" },
    testTimeout: 30_000,
    hookTimeout: 30_000,
  },
});
