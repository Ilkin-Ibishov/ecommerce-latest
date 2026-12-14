import { describe, it, expect } from "vitest";
import { checkProductionConfig } from "../../src/lib/production-config";

const BASE = {
  SUPABASE_URL: "https://abc.supabase.co",
  SUPABASE_ANON_KEY: "anon",
  PLATFORM_DOMAIN: "satio.az",
  ALLOWED_ORIGINS: "https://satio.az",
  MESSAGING_CREDENTIALS_KEY: "k",
  ULTRAMSG_INSTANCE: "i",
  ULTRAMSG_TOKEN: "t",
  SENTRY_DSN: "https://x@sentry.io/1",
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

  it("allows a rate-limit switch explicitly set to 0", () => {
    const r = checkProductionConfig({ ...BASE, NODE_ENV: "production", E2E_DISABLE_AUTH_RATELIMIT: "0" });
    expect(r.errors).toEqual([]);
  });

  it("refuses a missing Supabase URL or anon key and a plain-http URL", () => {
    const missing = checkProductionConfig({ NODE_ENV: "production" });
    expect(missing.errors.join(" ")).toContain("SUPABASE_URL");
    expect(missing.errors.join(" ")).toContain("SUPABASE_ANON_KEY");
    const http = checkProductionConfig({ ...BASE, NODE_ENV: "production", SUPABASE_URL: "http://x" });
    expect(http.errors.join(" ")).toContain("https://");
  });

  it("only warns when a recommended setting is missing, so the test host still starts", () => {
    const { PLATFORM_DOMAIN: _d, SENTRY_DSN: _s, ...rest } = BASE;
    const r = checkProductionConfig({ ...rest, NODE_ENV: "production" });
    expect(r.errors).toEqual([]);
    expect(r.warnings.map((w) => w.split(" ")[0])).toEqual(["PLATFORM_DOMAIN", "SENTRY_DSN"]);
  });
});
