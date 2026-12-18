import { describe, it, expect, vi } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const ADMIN_SUPABASE_ERROR = /SUPABASE_SERVICE_ROLE_KEY/;

describe("SEC-006: getAdminSupabase() fail-fast on missing service key", () => {
  it("throws when SUPABASE_SERVICE_ROLE_KEY is unset", async () => {
    const original = process.env.SUPABASE_SERVICE_ROLE_KEY;
    try {
      delete process.env.SUPABASE_SERVICE_ROLE_KEY;
      vi.resetModules();
      const mod = await import("../../src/lib/supabase");
      expect(() => mod.getAdminSupabase()).toThrow(ADMIN_SUPABASE_ERROR);
    } finally {
      if (original === undefined) delete process.env.SUPABASE_SERVICE_ROLE_KEY;
      else process.env.SUPABASE_SERVICE_ROLE_KEY = original;
      vi.resetModules();
    }
  });

  it("returns a usable service-role client when SUPABASE_SERVICE_ROLE_KEY is set", async () => {
    const origUrl = process.env.SUPABASE_URL;
    const origKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
    try {
      process.env.SUPABASE_URL = origUrl || "http://127.0.0.1:54321";
      process.env.SUPABASE_SERVICE_ROLE_KEY = origKey || "test-service-role-key";
      vi.resetModules();
      const mod = await import("../../src/lib/supabase");
      const client = mod.getAdminSupabase();
      expect(client).toBeTruthy();
      expect(typeof client.from).toBe("function");
    } finally {
      if (origUrl === undefined) delete process.env.SUPABASE_URL;
      else process.env.SUPABASE_URL = origUrl;
      if (origKey === undefined) delete process.env.SUPABASE_SERVICE_ROLE_KEY;
      else process.env.SUPABASE_SERVICE_ROLE_KEY = origKey;
      vi.resetModules();
    }
  });
});

describe("SEC-006: boot guard exits before listen() when service key is missing", () => {
  it("does not reach app.listen() when SUPABASE_SERVICE_ROLE_KEY is unset", async () => {
    const originalKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
    const originalPort = process.env.PORT;
    const listen = vi.fn();
    try {
      process.env.PORT = "5000";
      delete process.env.SUPABASE_SERVICE_ROLE_KEY;

      vi.doMock("../../src/app", () => ({ default: { listen } }));
      vi.doMock("../../src/lib/supabase", () => ({
        getAdminSupabase: () => {
          throw new Error("SUPABASE_SERVICE_ROLE_KEY is required");
        },
        getSupabase: () => ({}),
      }));
      vi.resetModules();

      try {
        await import("../../src/index");
      } catch {
        // Expected fail-fast boot error.
      }

      expect(listen).not.toHaveBeenCalled();
    } finally {
      vi.doUnmock("../../src/app");
      vi.doUnmock("../../src/lib/supabase");
      if (originalKey === undefined) delete process.env.SUPABASE_SERVICE_ROLE_KEY;
      else process.env.SUPABASE_SERVICE_ROLE_KEY = originalKey;
      if (originalPort === undefined) delete process.env.PORT;
      else process.env.PORT = originalPort;
      vi.resetModules();
    }
  });
});

describe("SEC-007: vercel.json build env ships no control-plane credentials", () => {
  const vercelJsonPath = resolve(import.meta.dirname, "../../../../vercel.json");

  function readBuildEnv(): Record<string, string> {
    const parsed = JSON.parse(readFileSync(vercelJsonPath, "utf8")) as {
      build?: { env?: Record<string, string> };
    };
    return parsed.build?.env ?? {};
  }

  it("contains no VITE_CONTROL_PLANE_* keys in build.env", () => {
    const env = readBuildEnv();
    const controlPlaneKeys = Object.keys(env).filter((k) => k.startsWith("VITE_CONTROL_PLANE_"));
    expect(controlPlaneKeys).toEqual([]);
    expect(env.VITE_CONTROL_PLANE_SUPABASE_URL).toBeUndefined();
    expect(env.VITE_CONTROL_PLANE_SUPABASE_ANON_KEY).toBeUndefined();
  });
});
