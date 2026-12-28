import { defineConfig } from "@playwright/test";

/**
 * The journeys on a real phone in the LambdaTest cloud (weekly, .github/workflows/journeys-real-devices.yml).
 * tests/helpers/journey-test.ts puts the journey's persona on the device named by LT_PLATFORM / LT_DEVICE /
 * LT_OS_VERSION; the phone opens the runner's local stack through the LambdaTest tunnel, so baseURL stays localhost.
 * One device session at a time: the plan's parallel sessions are few and every one costs minutes.
 */
export default defineConfig({
  testDir: "./tests/e2e/journeys",
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: [["github"], ["list"]],
  timeout: 240_000,
  use: {
    baseURL: process.env.BASE_URL || "http://localhost:3000",
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
});
