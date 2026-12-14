import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import express from "express";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";

const mocks = vi.hoisted(() => ({
  adminStoreDomainRow: null as unknown,
  fetchSpy: vi.fn(),
  requireAdminMode: "allow" as "allow" | "forbid",
  resolvedStoreId: "00000000-0000-4000-8000-0000000000b1",
}));

vi.mock("../../src/lib/supabase", () => ({
  getAdminSupabase: () => ({
    from: () => ({
      select: () => ({
        ilike: () => ({
          maybeSingle: async () => ({ data: mocks.adminStoreDomainRow, error: null }),
        }),
      }),
    }),
  }),
  getSupabase: () => ({}),
}));

vi.mock("../../src/middlewares/requireAdmin", () => ({
  requireAdmin: (
    req: { store?: { id: string }; storeId?: string },
    res: { status: (c: number) => { json: (b: unknown) => void } },
    next: () => void,
  ) => {
    if (mocks.requireAdminMode === "forbid") {
      res.status(403).json({ error: "Forbidden" });
      return;
    }
    req.storeId = req.store?.id ?? mocks.resolvedStoreId;
    next();
  },
}));

import { storeContext } from "../../src/middlewares/storeContext";
import notificationsProxyRouter from "../../src/routes/platform/notifications-proxy";
import { storeCredentialFor } from "../../src/lib/platform/store-credential";

const STORE_B = "00000000-0000-4000-8000-0000000000b1";

describe("S16 A3: GET /platform/notifications store context & proxy", () => {
  let server: Server;
  let baseUrl: string;
  const realFetch = globalThis.fetch;

  beforeEach(async () => {
    vi.clearAllMocks();
    mocks.requireAdminMode = "allow";
    mocks.adminStoreDomainRow = {
      verified_at: "2026-12-01T00:00:00Z",
      stores: { id: STORE_B, slug: "shop-b", status: "active" },
    };
    const app = express();
    app.use((req, _res, next) => {
      (req as unknown as { log: Record<string, () => void> }).log = {
        info: () => {},
        warn: () => {},
        error: () => {},
      };
      next();
    });
    app.use("/api", storeContext, notificationsProxyRouter);
    // Representative POST /platform/notifications super-admin route must stay store-exempt
    app.post("/api/platform/notifications", (_req, res) => {
      res.status(201).json({ exempt: true });
    });
    await new Promise<void>((resolve) => {
      server = app.listen(0, () => resolve());
    });
    baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

    vi.stubGlobal("fetch", async (input: string | URL | Request, init?: RequestInit) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
      if (url.startsWith(baseUrl)) {
        return realFetch(input, init);
      }
      return mocks.fetchSpy(url, init);
    });
  });

  afterEach(async () => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });

  it("requires a store host in production for GET /platform/notifications while keeping POST exempt", async () => {
    vi.stubEnv("NODE_ENV", "production");
    const getRes = await realFetch(`${baseUrl}/api/platform/notifications`);
    expect(getRes.status).toBe(400);
    expect(await getRes.json()).toEqual({ error: "Store host required" });

    const trailingSlashRes = await realFetch(`${baseUrl}/api/platform/notifications/`);
    expect(trailingSlashRes.status).toBe(400);
    expect(await trailingSlashRes.json()).toEqual({ error: "Store host required" });

    const postRes = await realFetch(`${baseUrl}/api/platform/notifications`, { method: "POST" });
    expect(postRes.status).toBe(201);
  });

  it("fails closed with 503 when control plane URL or credential is unset", async () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("PLATFORM_CONTROL_PLANE_URL", "");
    vi.stubEnv("STORE_PLATFORM_SECRET", "");
    vi.stubEnv("PLATFORM_SECRET_MASTER", "");

    const res = await realFetch(`${baseUrl}/api/platform/notifications`, {
      headers: { "x-store-host": "shop-b.satio.az" },
    });
    expect(res.status).toBe(503);
    expect(mocks.fetchSpy).not.toHaveBeenCalled();
  });

  it("resolves store from host and forwards x-store-id and per-store credential to store-feed", async () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("PLATFORM_CONTROL_PLANE_URL", "https://cp.example.test/");
    vi.stubEnv("PLATFORM_SECRET_MASTER", "master-secret-123");
    mocks.fetchSpy.mockResolvedValue(
      new Response(JSON.stringify({ data: [{ id: "n1", content: "Hi" }], unread_count: 1 }), { status: 200 }),
    );

    const res = await realFetch(`${baseUrl}/api/platform/notifications`, {
      headers: { "x-store-host": "shop-b.satio.az" },
    });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ data: [{ id: "n1", content: "Hi" }], unread_count: 1 });

    expect(mocks.fetchSpy).toHaveBeenCalledTimes(1);
    const [upstreamUrl, init] = mocks.fetchSpy.mock.calls[0] as [string, { headers: Record<string, string> }];
    expect(upstreamUrl).toBe("https://cp.example.test/api/platform/store-feed/notifications");
    expect(init.headers["x-store-id"]).toBe(STORE_B);
    expect(init.headers.Authorization).toBe(`Bearer ${storeCredentialFor(STORE_B)}`);
  });

  it("returns 502 cleanly when upstream fetch rejects", async () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("PLATFORM_CONTROL_PLANE_URL", "https://cp.example.test");
    vi.stubEnv("STORE_PLATFORM_SECRET", "legacy-secret");
    mocks.fetchSpy.mockRejectedValue(new Error("connect ECONNREFUSED"));

    const res = await realFetch(`${baseUrl}/api/platform/notifications`, {
      headers: { "x-store-host": "shop-b.satio.az" },
    });
    expect(res.status).toBe(502);
    expect(await res.json()).toEqual({ error: "Upstream unavailable" });
  });
});
