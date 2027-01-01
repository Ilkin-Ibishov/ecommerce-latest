import { describe, it, expect, vi, beforeEach } from "vitest";
import { withStoreEq } from "./helpers/store-scope-mock";

const mocks = vi.hoisted(() => ({
  mockAdmin: null as unknown,
  rows: [] as unknown[],
}));

vi.mock("../../src/middlewares/platformStatus", () => ({
  platformStatus: () => (_req: unknown, _res: unknown, next: () => void) => next(),
}));
vi.mock("../../src/lib/store-db", () => ({
  storeDb: () => mocks.mockAdmin,
}));
vi.mock("../../src/lib/category-reads", () => ({
  loadCategories: async () => ({
    rows: [{ id: "cat-1", slug: "gifts", parent_id: null, previous_slugs: [], is_active: true }],
    visible: new Set(["cat-1"]),
  }),
  visibleProductCounts: async () => new Map([["cat-1", 1]]),
  publicCategory: (r: Record<string, unknown>) => r,
}));

import { setPublicStorefrontCache } from "../../src/lib/public-cache";
import bannersRouter from "../../src/routes/banners";
import categoriesRouter from "../../src/routes/categories";
import siteSettingsRouter from "../../src/routes/site-settings";

interface RouteLayer {
  route?: { path: string; methods: Record<string, boolean>; stack: Array<{ handle: (req: unknown, res: unknown, next: () => void) => unknown }> };
}

async function invokeGet(router: unknown, routePath: string, params: Record<string, string> = {}) {
  const layer = ((router as { stack?: RouteLayer[] }).stack ?? []).find((l) => l.route?.path === routePath && l.route.methods.get);
  if (!layer?.route) throw new Error(`GET ${routePath} not found`);
  const headers = new Map<string, string>();
  const vary = new Set<string>();
  let status = 200;
  let body: unknown;
  let sent = false;
  const req = { method: "GET", params, query: {}, headers: {}, log: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } };
  const res = {
    set(k: string, v: string) { headers.set(k.toLowerCase(), v); return this; },
    vary(v: string) { vary.add(v); return this; },
    status(c: number) { status = c; return this; },
    json(p: unknown) { body = p; sent = true; return this; },
  };
  for (const h of layer.route.stack) {
    if (sent) break;
    let advanced = false;
    await h.handle(req, res, () => { advanced = true; });
    if (!advanced && !sent) break;
  }
  return { status, body, headers, vary };
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe("PR #745 cache-header security & correctness", () => {
  it("setPublicStorefrontCache uses private max-age=60 and Vary: Origin, X-Store-Host, X-Store-Id", () => {
    const headers = new Map<string, string>();
    const vary: string[] = [];
    setPublicStorefrontCache({
      set(k: string, v: string) { headers.set(k, v); return this; },
      vary(v: string) { vary.push(v); return this; },
    } as never);
    expect(headers.get("Cache-Control")).toBe("private, max-age=60");
    expect(vary).toEqual(["Origin", "X-Store-Host", "X-Store-Id"]);
  });

  it("GET /banners sets private cache headers", async () => {
    mocks.mockAdmin = {
      from: () => ({ select: () => ({ eq: () => withStoreEq({ order: async () => ({ data: [], error: null }) }) }) }),
    };
    const res = await invokeGet(bannersRouter, "/banners");
    expect(res.headers.get("cache-control")).toBe("private, max-age=60");
    expect([...res.vary]).toEqual(["Origin", "X-Store-Host", "X-Store-Id"]);
  });

  it("GET /categories sets private cache headers while GET /categories/:slug/products (live stock) does not", async () => {
    mocks.mockAdmin = {
      from: (table: string) => {
        if (table === "products") {
          const chain = {
            select: () => chain,
            in: () => chain,
            eq: () => chain,
            gt: () => chain,
            order: () => chain,
            range: async () => ({ data: [{ id: "p1", stock: 3, product_categories: [] }], count: 1, error: null }),
          };
          return chain;
        }
        return {
          select: () => ({ in: async () => ({ data: [{ product_id: "p1", available_quantity: 2 }] }) }),
        };
      },
    };
    const prodRes = await invokeGet(categoriesRouter, "/categories/:slug/products", { slug: "gifts" });
    expect(prodRes.status).toBe(200);
    expect(prodRes.headers.has("cache-control")).toBe(false);
    expect(prodRes.vary.size).toBe(0);

    const listRes = await invokeGet(categoriesRouter, "/categories");
    expect(listRes.status).toBe(200);
    expect(listRes.headers.get("cache-control")).toBe("private, max-age=60");
    expect([...listRes.vary]).toEqual(["Origin", "X-Store-Host", "X-Store-Id"]);
  });

  it("GET /site-settings does not cache fallback DEFAULT_SETTINGS on DB error, and caches valid settings", async () => {
    mocks.mockAdmin = {
      from: (table: string) => {
        if (table === "site_settings") {
          return { select: () => ({ single: async () => ({ data: null, error: { message: "db error" } }) }) };
        }
        return { select: () => ({ in: async () => ({ data: [] }) }) };
      },
    };
    const errRes = await invokeGet(siteSettingsRouter, "/site-settings");
    expect(errRes.status).toBe(200);
    expect(errRes.headers.has("cache-control")).toBe(false);

    mocks.mockAdmin = {
      from: (table: string) => {
        if (table === "site_settings") {
          return { select: () => ({ single: async () => ({ data: { id: "s1", store_name: { az: "Shop" } }, error: null }) }) };
        }
        return { select: () => ({ in: async () => ({ data: [] }) }) };
      },
    };
    const okRes = await invokeGet(siteSettingsRouter, "/site-settings");
    expect(okRes.status).toBe(200);
    expect(okRes.headers.get("cache-control")).toBe("private, max-age=60");
  });
});
