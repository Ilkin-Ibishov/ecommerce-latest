import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import { isProductionRuntime } from "../../src/lib/runtime-env";

vi.mock("../../src/lib/supabase", () => ({ getAdminSupabase: () => ({}), getSupabase: () => ({}) }));

const STORE = "00000000-0000-4000-8000-00000000000a";

beforeEach(() => vi.resetModules());
afterEach(() => vi.unstubAllEnvs());

describe("isProductionRuntime", () => {
  it("is true for NODE_ENV=production", () => {
    expect(isProductionRuntime({ NODE_ENV: "production" })).toBe(true);
  });
  it("is true on Railway/Vercel even when NODE_ENV is unset", () => {
    expect(isProductionRuntime({ RAILWAY_ENVIRONMENT: "production" })).toBe(true);
    expect(isProductionRuntime({ RAILWAY_PROJECT_ID: "x" })).toBe(true);
    expect(isProductionRuntime({ VERCEL: "1" })).toBe(true);
    expect(isProductionRuntime({ RENDER: "true" })).toBe(true);
  });
  it("is false for plain local dev and test", () => {
    expect(isProductionRuntime({})).toBe(false);
    expect(isProductionRuntime({ NODE_ENV: "test" })).toBe(false);
  });
});

describe("hard-coded OTP 999999 is impossible in production", () => {
  it("refuses to boot with DEV_LOGIN_PHONES set and NODE_ENV=production", async () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("DEV_LOGIN_PHONES", "+994551112233");
    await expect(import("../../src/lib/otp")).rejects.toThrow(/DEV_LOGIN_PHONES/);
  });
  it("refuses to boot with DEV_LOGIN_PHONES on Railway with NODE_ENV unset", async () => {
    vi.stubEnv("NODE_ENV", "");
    vi.stubEnv("RAILWAY_ENVIRONMENT", "production");
    vi.stubEnv("DEV_LOGIN_PHONES", "+994551112233");
    await expect(import("../../src/lib/otp")).rejects.toThrow(/DEV_LOGIN_PHONES/);
  });
  it("rejects 999999 for built-in test phones on Railway with NODE_ENV unset", async () => {
    vi.stubEnv("NODE_ENV", "");
    vi.stubEnv("RAILWAY_ENVIRONMENT", "production");
    vi.stubEnv("DEV_LOGIN_PHONES", "");
    const { verifyOTP } = await import("../../src/lib/otp");
    const r = await verifyOTP(STORE, "+994550000001", "999999").catch(() => ({ valid: false }));
    expect(r.valid).toBe(false);
  });
  it("still accepts 999999 for a dev login phone locally", async () => {
    vi.stubEnv("NODE_ENV", "development");
    vi.stubEnv("DEV_LOGIN_PHONES", "+994551112233");
    const { verifyOTP } = await import("../../src/lib/otp");
    expect((await verifyOTP(STORE, "+994551112233", "999999")).valid).toBe(true);
  });
});
