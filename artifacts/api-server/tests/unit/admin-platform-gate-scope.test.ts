import { describe, it, expect, vi, beforeEach, afterEach, beforeAll, afterAll } from "vitest";
import express from "express";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import {
  resetPlatformStatusCache,
  refreshPlatformStatusCache,
} from "../../src/middlewares/platformStatus";

const mockAdminClient = {
  from: () => ({
    select: () => ({
      // Chainable: the store scope adds .eq("store_id", ...) before any other filter.
      eq: () => {
        const q = Promise.resolve({ count: 1, error: null }) as Promise<{ count: number; error: null }> & { eq?: () => unknown };
        q.eq = () => Promise.resolve({ count: 1, error: null });
        return q;
      },
      then: (resolve: (v: unknown) => unknown) =>
        Promise.resolve({ count: 5, error: null }).then(resolve),
    }),
  }),
  // #658: the product count comes from plan_product_count.
  rpc: () => Promise.resolve({ data: 5, error: null }),
};

// Mock Supabase and the requireAdmin middleware so GET /api/admin/usage returns 200 offline with no network I/O.
vi.mock("../../src/lib/supabase", () => ({
  getAdminSupabase: () => mockAdminClient,
  getSupabase: () => mockAdminClient,
}));

vi.mock("../../src/middlewares/requireAdmin", () => ({
  requireAdmin: (
    req: { user?: unknown; admin?: unknown },
    _res: unknown,
    next: () => void,
  ): void => {
    req.user = { id: "admin-1" };
    req.admin = mockAdminClient;
    next();
  },
}));

/**
 * API-012: The admin router's platform-status gate must only apply to /admin/*
 * routes and must never intercept downstream /api routers (cart, wishlist, etc.).
 */
describe("API-012: admin router platform-status gate scoping", () => {
  let server: Server;
  let baseUrl: string;
  const originalFetch = globalThis.fetch;

  beforeAll(async () => {
    const adminRouter = (await import("../../src/routes/admin/index")).default;

    const app = express();
    app.use(express.json());
    app.use((req, _res, next) => {
      req.store = { id: "00000000-0000-4000-8000-000000000001", slug: "", status: "active" };
      (req as unknown as { log: Record<string, unknown> }).log = {
        info: vi.fn(),
        warn: vi.fn(),
        error: vi.fn(),
      };
      next();
    });

    // Mirror routes/index.ts: adminRouter mounted at /api with NO prefix,
    // followed by storefront routers such as cart and wishlist.
    app.use("/api", adminRouter);
    app.post("/api/cart/merge", (_req, res): void => {
      res.status(200).json({ reached: "cart-merge" });
    });
    app.post("/api/wishlist", (_req, res): void => {
      res.status(200).json({ reached: "wishlist" });
    });

    await new Promise<void>((resolve) => {
      server = app.listen(0, () => resolve());
    });
    const { port } = server.address() as AddressInfo;
    baseUrl = `http://127.0.0.1:${port}`;
  });

  afterAll(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });

  beforeEach(async () => {
    resetPlatformStatusCache();
    vi.stubEnv("PLATFORM_STATUS_URL", "http://control-plane.invalid/platform/store-status");
    vi.stubEnv("STORE_ID", "store-1");
    vi.stubEnv("STORE_PLATFORM_SECRET", "secret-1");

    // Stub fetch ONLY for the control-plane status URL; delegate localhost HTTP requests to real fetch.
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
        const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
        if (url.includes("control-plane.invalid")) {
          return new Response(JSON.stringify({ platform_status: "suspended" }), {
            status: 200,
            headers: { "Content-Type": "application/json" },
          });
        }
        return originalFetch(input, init);
      }),
    );

    await refreshPlatformStatusCache();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    resetPlatformStatusCache();
  });

  it("does not apply the admin gate to POST /api/cart/merge when store is suspended", async () => {
    const res = await originalFetch(`${baseUrl}/api/cart/merge`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({}),
    });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ reached: "cart-merge" });
  });

  it("does not apply the admin gate to POST /api/wishlist when store is suspended", async () => {
    const res = await originalFetch(`${baseUrl}/api/wishlist`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({}),
    });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ reached: "wishlist" });
  });

  it("blocks PATCH /api/admin/products/:id with 403 admin_write gate when store is suspended", async () => {
    const res = await originalFetch(`${baseUrl}/api/admin/products/prod-123`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ price: 10 }),
    });
    expect(res.status).toBe(403);
    expect(await res.json()).toEqual({
      error: "Store is suspended, write operations are blocked",
    });
  });

  it("still allows GET /api/admin/usage (200) through admin_read gate when store is suspended", async () => {
    const res = await originalFetch(`${baseUrl}/api/admin/usage`, {
      method: "GET",
    });
    expect(res.status).toBe(200);
  });
});
