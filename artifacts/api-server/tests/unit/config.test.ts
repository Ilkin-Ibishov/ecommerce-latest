import { afterEach, describe, expect, it } from "vitest";
import { ZodError } from "zod";
import { config, getConfig, parseConfig, resetConfigForTest } from "../../src/lib/config";

const keys = [
  "NODE_ENV",
  "RAILWAY_ENVIRONMENT",
  "ALLOW_DEFAULT_STORE",
  "ALLOWED_ORIGINS",
  "MULTI_TENANT_ACTIVATION",
  "TRIAL_DAYS",
  "RBAC_ROLE_EDITOR",
  "SENTRY_TRACES_SAMPLE_RATE",
  "OTP_STORE_DAILY_CAP",
] as const;
const saved = Object.fromEntries(keys.map((k) => [k, process.env[k]]));

afterEach(() => {
  for (const k of keys) {
    if (saved[k] === undefined) delete process.env[k];
    else process.env[k] = saved[k];
  }
  resetConfigForTest();
});

describe("config", () => {
  it("reads env lazily on every access", () => {
    process.env.TRIAL_DAYS = "5";
    expect(config.trialDays).toBe("5");
    process.env.TRIAL_DAYS = "9";
    expect(config.trialDays).toBe("9");
  });

  it("requires explicit ALLOW_DEFAULT_STORE outside production and always fails closed in production", () => {
    delete process.env.RAILWAY_ENVIRONMENT;
    delete process.env.ALLOW_DEFAULT_STORE;
    process.env.NODE_ENV = "development";
    expect(config.allowDefaultStore).toBe(false);
    process.env.NODE_ENV = "test";
    expect(config.allowDefaultStore).toBe(false);

    process.env.ALLOW_DEFAULT_STORE = "1";
    expect(config.allowDefaultStore).toBe(true);
    process.env.ALLOW_DEFAULT_STORE = "true";
    expect(config.allowDefaultStore).toBe(true);
    process.env.ALLOW_DEFAULT_STORE = "0";
    expect(config.allowDefaultStore).toBe(false);
    process.env.ALLOW_DEFAULT_STORE = "false";
    expect(config.allowDefaultStore).toBe(false);

    process.env.ALLOW_DEFAULT_STORE = "1";
    process.env.NODE_ENV = "production";
    expect(config.allowDefaultStore).toBe(false);
    process.env.NODE_ENV = "development";
    process.env.RAILWAY_ENVIRONMENT = "production";
    expect(config.allowDefaultStore).toBe(false);
  });

  it("parses allowed origins and the activation flag", () => {
    process.env.ALLOWED_ORIGINS = " https://a.test , ,https://b.test";
    expect(config.allowedOrigins).toEqual(["https://a.test", "https://b.test"]);
    delete process.env.MULTI_TENANT_ACTIVATION;
    expect(config.multiTenantActivation).toBe(false);
    process.env.MULTI_TENANT_ACTIVATION = "1";
    expect(config.multiTenantActivation).toBe(true);
  });

  it("reads the role editor flag (#538 §14.3): trimmed, empty when unset", () => {
    delete process.env.RBAC_ROLE_EDITOR;
    expect(config.rbacRoleEditor).toBe("");
    process.env.RBAC_ROLE_EDITOR = " all ";
    expect(config.rbacRoleEditor).toBe("all");
  });

  it("validates and returns typed config via parseConfig and getConfig", () => {
    const parsed = parseConfig({
      NODE_ENV: "development",
      ALLOW_DEFAULT_STORE: "TRUE",
      SENTRY_TRACES_SAMPLE_RATE: "0.25",
      OTP_STORE_DAILY_CAP: "500",
      EVOLUTION_API_URL: " https://evo.example.test/// ",
      ALLOWED_ORIGINS: "https://shop.test, https://admin.test",
    });
    expect(parsed.allowDefaultStore).toBe(true);
    expect(parsed.sentryTracesSampleRate).toBe(0.25);
    expect(parsed.otpStoreDailyCap).toBe(500);
    expect(parsed.evolutionApiUrl).toBe("https://evo.example.test");
    expect(parsed.allowedOrigins).toEqual(["https://shop.test", "https://admin.test"]);

    process.env.OTP_STORE_DAILY_CAP = "42";
    resetConfigForTest();
    expect(getConfig().otpStoreDailyCap).toBe(42);
  });

  it("rejects invalid typed config values with ZodError", () => {
    expect(() => parseConfig({ ALLOW_DEFAULT_STORE: "maybe" })).toThrow(ZodError);
    expect(() => parseConfig({ SENTRY_TRACES_SAMPLE_RATE: "not-a-number" })).toThrow(ZodError);
    expect(() => parseConfig({ SENTRY_TRACES_SAMPLE_RATE: "1.5" })).toThrow(ZodError);
    expect(() => parseConfig({ OTP_STORE_DAILY_CAP: "0" })).toThrow(ZodError);
    expect(() => parseConfig({ OTP_STORE_DAILY_CAP: "3.5" })).toThrow(ZodError);
  });
});
