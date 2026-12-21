import { afterEach, describe, expect, it } from "vitest";
import { config } from "../../src/lib/config";

const keys = ["NODE_ENV", "RAILWAY_ENVIRONMENT", "ALLOWED_ORIGINS", "MULTI_TENANT_ACTIVATION", "TRIAL_DAYS", "RBAC_ROLE_EDITOR"] as const;
const saved = Object.fromEntries(keys.map((k) => [k, process.env[k]]));

afterEach(() => {
  for (const k of keys) {
    if (saved[k] === undefined) delete process.env[k];
    else process.env[k] = saved[k];
  }
});

describe("config", () => {
  it("reads env lazily on every access", () => {
    process.env.TRIAL_DAYS = "5";
    expect(config.trialDays).toBe("5");
    process.env.TRIAL_DAYS = "9";
    expect(config.trialDays).toBe("9");
  });

  it("allows the default store only outside a real deployment", () => {
    delete process.env.RAILWAY_ENVIRONMENT;
    process.env.NODE_ENV = "development";
    expect(config.allowDefaultStore).toBe(true);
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
});
