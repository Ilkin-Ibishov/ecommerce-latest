import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import express from "express";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";

vi.mock("../../src/lib/supabase", () => ({
  getAdminSupabase: () => ({
    from: () => ({
      select: () => ({
        ilike: () => ({
          maybeSingle: async () => ({ data: null, error: null }),
        }),
      }),
    }),
  }),
  getSupabase: () => ({}),
}));

import { storeContext } from "../../src/middlewares/storeContext";
import { FIRST_STORE_ID, storeIdOf } from "../../src/lib/store-scope";

describe("S7: explicit ALLOW_DEFAULT_STORE instead of NODE_ENV fallback", () => {
  let server: Server;
  let baseUrl: string;

  beforeEach(async () => {
    const app = express();
    app.use((req, _res, next) => {
      (req as unknown as { log: Record<string, () => void> }).log = {
        info: () => {},
        warn: () => {},
        error: () => {},
      };
      next();
    });
    app.use("/api", storeContext);
    app.get("/api/ping", (req, res) => {
      res.json({ storeId: storeIdOf(req) });
    });
    await new Promise<void>((resolve) => {
      server = app.listen(0, () => resolve());
    });
    baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });

  afterEach(async () => {
    vi.unstubAllEnvs();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });

  it("does not fall back to default store when ALLOW_DEFAULT_STORE is unset, even in development", async () => {
    vi.stubEnv("NODE_ENV", "development");
    vi.stubEnv("ALLOW_DEFAULT_STORE", "");

    const res = await fetch(`${baseUrl}/api/ping`);
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: "Store host required" });
    expect(() => storeIdOf({})).toThrow("storeContext middleware did not run");
  });

  it.each(["1", "true"])(
    "falls back to FIRST_STORE_ID when ALLOW_DEFAULT_STORE=%s outside production",
    async (flag) => {
      vi.stubEnv("NODE_ENV", "development");
      vi.stubEnv("ALLOW_DEFAULT_STORE", flag);

      const res = await fetch(`${baseUrl}/api/ping`);
      expect(res.status).toBe(200);
      expect(await res.json()).toEqual({ storeId: FIRST_STORE_ID });
      expect(storeIdOf({})).toBe(FIRST_STORE_ID);
    },
  );

  it("fails closed in production even when ALLOW_DEFAULT_STORE=1", async () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("ALLOW_DEFAULT_STORE", "1");

    const res = await fetch(`${baseUrl}/api/ping`);
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: "Store host required" });
    expect(() => storeIdOf({})).toThrow("storeContext middleware did not run");
  });

  it("fails closed on Railway runtime even with NODE_ENV unset and ALLOW_DEFAULT_STORE=true", async () => {
    vi.stubEnv("NODE_ENV", "");
    vi.stubEnv("RAILWAY_ENVIRONMENT", "production");
    vi.stubEnv("ALLOW_DEFAULT_STORE", "true");

    const res = await fetch(`${baseUrl}/api/ping`);
    expect(res.status).toBe(400);
    expect(() => storeIdOf({})).toThrow("storeContext middleware did not run");
  });
});
