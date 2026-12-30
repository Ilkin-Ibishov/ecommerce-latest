import { describe, it, expect } from "vitest";
import { checkProductionConfig } from "../../src/lib/production-config";

const BASE = {
  SUPABASE_URL: "https://abc.supabase.co",
  SUPABASE_ANON_KEY: "anon",
  PLATFORM_DOMAIN: "satio.az",
  ALLOWED_ORIGINS: "https://satio.az",
  MESSAGING_CREDENTIALS_KEY: "k",
  PLATFORM_SECRET_MASTER: "m",
  ULTRAMSG_INSTANCE: "i",
  ULTRAMSG_TOKEN: "t",
  SENTRY_DSN: "https://x@sentry.io/1",
  R2_ACCOUNT_ID: "acc",
  R2_ACCESS_KEY_ID: "key",
  R2_SECRET_ACCESS_KEY: "sec",
  R2_BUCKET: "satio-media-prod",
  R2_PUBLIC_URL: "https://media.satio.website",
};

describe("checkProductionConfig (S16 launch gate)", () => {
  it("checks nothing in development", () => {
    const r = checkProductionConfig({ NODE_ENV: "development", E2E_DISABLE_AUTH_RATELIMIT: "1" });
    expect(r).toEqual({ production: false, errors: [], warnings: [] });
  });

  it("passes a complete production setup", () => {
    const r = checkProductionConfig({ ...BASE, NODE_ENV: "production" });
    expect(r.production).toBe(true);
    expect(r.errors).toEqual([]);
    expect(r.warnings).toEqual([]);
  });

  it.each(["E2E_DISABLE_GLOBAL_RATELIMIT", "E2E_DISABLE_AUTH_RATELIMIT"])(
    "refuses %s in production, also on a Railway host without NODE_ENV",
    (name) => {
      const r = checkProductionConfig({ ...BASE, RAILWAY_ENVIRONMENT: "production", [name]: "1" });
      expect(r.errors.join(" ")).toContain(name);
    },
  );

  it.each(["1", "true"])("refuses ALLOW_DEFAULT_STORE=%s in production", (val) => {
    const r = checkProductionConfig({ ...BASE, NODE_ENV: "production", ALLOW_DEFAULT_STORE: val });
    expect(r.errors.join(" ")).toContain("ALLOW_DEFAULT_STORE");
  });

  it("allows a rate-limit switch set to anything but 1, as the app only treats 1 as off", () => {
    const r = checkProductionConfig({ ...BASE, NODE_ENV: "production", E2E_DISABLE_AUTH_RATELIMIT: "0", E2E_DISABLE_GLOBAL_RATELIMIT: "" });
    expect(r.errors).toEqual([]);
  });

  it("refuses VITE_SUPABASE_URL or the anon key differing from the plain name", () => {
    const url = checkProductionConfig({ ...BASE, NODE_ENV: "production", VITE_SUPABASE_URL: "https://other.supabase.co" });
    expect(url.errors.join(" ")).toContain("VITE_SUPABASE_URL");
    const key = checkProductionConfig({ ...BASE, NODE_ENV: "production", VITE_SUPABASE_ANON_KEY: "other" });
    expect(key.errors.join(" ")).toContain("VITE_SUPABASE_ANON_KEY");
    const same = checkProductionConfig({ ...BASE, NODE_ENV: "production", VITE_SUPABASE_URL: BASE.SUPABASE_URL });
    expect(same.errors).toEqual([]);
  });

  it("refuses a missing Supabase URL or anon key and a plain-http URL", () => {
    const missing = checkProductionConfig({ NODE_ENV: "production" });
    expect(missing.errors.join(" ")).toContain("SUPABASE_URL");
    expect(missing.errors.join(" ")).toContain("SUPABASE_ANON_KEY");
    const http = checkProductionConfig({ ...BASE, NODE_ENV: "production", SUPABASE_URL: "http://x" });
    expect(http.errors.join(" ")).toContain("https://");
  });

  it("only warns when a recommended setting is missing, so the test host still starts", () => {
    const { PLATFORM_DOMAIN: _d, PLATFORM_SECRET_MASTER: _m, SENTRY_DSN: _s, ...rest } = BASE;
    const r = checkProductionConfig({ ...rest, NODE_ENV: "production" });
    expect(r.errors).toEqual([]);
    expect(r.warnings.map((w) => w.split(" ")[0])).toEqual(["PLATFORM_DOMAIN", "PLATFORM_SECRET_MASTER", "SENTRY_DSN"]);
  });

  it("warns when R2 is unconfigured and errors when R2 is partially configured or uses http", () => {
    const { R2_ACCOUNT_ID: _a, R2_ACCESS_KEY_ID: _k, R2_SECRET_ACCESS_KEY: _s, R2_BUCKET: _b, R2_PUBLIC_URL: _u, ...noR2 } = BASE;
    const unset = checkProductionConfig({ ...noR2, NODE_ENV: "production" });
    expect(unset.errors).toEqual([]);
    expect(unset.warnings.map((w) => w.split(" ")[0])).toEqual(["R2_ACCOUNT_ID"]);

    const partial = checkProductionConfig({ ...noR2, NODE_ENV: "production", R2_ACCOUNT_ID: "acc" });
    expect(partial.errors.join(" ")).toContain("Incomplete R2");

    const httpR2 = checkProductionConfig({ ...BASE, NODE_ENV: "production", R2_PUBLIC_URL: "http://media.satio.website" });
    expect(httpR2.errors.join(" ")).toContain("R2_PUBLIC_URL");
  });

  it("accepts Evolution platform vars in place of UltraMsg and warns when webhook secret or both senders are missing", () => {
    const { ULTRAMSG_INSTANCE: _i, ULTRAMSG_TOKEN: _t, ...withoutUltramsg } = BASE;

    const none = checkProductionConfig({ ...withoutUltramsg, NODE_ENV: "production" });
    expect(none.errors).toEqual([]);
    expect(none.warnings.map((w) => w.split(" ")[0])).toEqual(["EVOLUTION_API_URL"]);

    const partial = checkProductionConfig({
      ...withoutUltramsg,
      NODE_ENV: "production",
      EVOLUTION_API_URL: "http://evolution.railway.internal:8080",
      EVOLUTION_WEBHOOK_SECRET: "wh-secret",
    });
    expect(partial.errors).toEqual([]);
    expect(partial.warnings.join(" ")).toContain("Incomplete Evolution configuration");

    const evoNoSecret = checkProductionConfig({
      ...withoutUltramsg,
      NODE_ENV: "production",
      EVOLUTION_API_URL: "http://evolution.railway.internal:8080",
      EVOLUTION_API_KEY: "evo-key",
      EVOLUTION_PLATFORM_INSTANCE: "platform_main",
      PUBLIC_API_URL: "https://api.satio.az",
    });
    expect(evoNoSecret.errors).toEqual([]);
    expect(evoNoSecret.warnings.map((w) => w.split(" ")[0])).toEqual(["EVOLUTION_WEBHOOK_SECRET"]);

    const evoComplete = checkProductionConfig({
      ...withoutUltramsg,
      NODE_ENV: "production",
      EVOLUTION_API_URL: "http://evolution.railway.internal:8080",
      EVOLUTION_API_KEY: "evo-key",
      EVOLUTION_PLATFORM_INSTANCE: "platform_main",
      EVOLUTION_WEBHOOK_SECRET: "wh-secret",
      EVOLUTION_WEBHOOK_URL: "http://api.railway.internal:8080/api/webhooks/evolution",
    });
    expect(evoComplete.errors).toEqual([]);
    expect(evoComplete.warnings).toEqual([]);
  });
});
