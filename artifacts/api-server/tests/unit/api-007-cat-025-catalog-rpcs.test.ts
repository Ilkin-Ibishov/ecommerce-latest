import { describe, it, expect, vi, beforeEach } from "vitest";
import { withStoreEq } from "./helpers/store-scope-mock";
import productsRouter from "../../src/routes/admin/products";
import brandsRouter from "../../src/routes/admin/brands-management";

const mocks = vi.hoisted(() => ({
  mockAdmin: null as unknown,
  writeAuditSpy: vi.fn(),
}));

vi.mock("../../src/lib/supabase", async () => {
  // #538: requireTeam reads the role and keys with one get_team_access call (helpers/team-mock).
  const { teamAccess } = await import("./helpers/team-mock");
  return {
  getSupabase: () => ({ auth: { getUser: async () => ({ data: { user: { id: "admin-1" } }, error: null }) } }),
  getAdminSupabase: () => ({
    from: (table: string) => {
      if (table === "users") {
        // chainable: the store scope adds .eq("store_id", ...)
        const q: Record<string, unknown> = { single: async () => ({ data: { role: "admin" }, error: null }), maybeSingle: async () => ({ data: { role: "admin" }, error: null }) };
        q.eq = () => q;
        return { select: () => q };
      }
      return (mocks.mockAdmin as { from: (t: string) => unknown }).from(table);
    },
    rpc: (fn: string, params: Record<string, unknown>) =>
      (fn === "get_team_access" ? { maybeSingle: async () => teamAccess("admin") } : ((fn: string, params: Record<string, unknown>) =>
      (mocks.mockAdmin as { rpc: (f: string, p: Record<string, unknown>) => unknown }).rpc(fn, params))(fn, params)),
  }),
};
});
vi.mock("../../src/lib/audit", () => ({ writeAudit: mocks.writeAuditSpy }));
vi.mock("../../src/lib/rpc", () => ({ setProductStockSafe: vi.fn() }));
vi.mock("../../src/lib/quota", () => ({ enforceQuota: () => (_req: unknown, _res: unknown, next: () => void) => next() }));

interface RouteLayer {
  route?: { path: string; methods: Record<string, boolean>; stack: Array<{ handle: (req: unknown, res: unknown, next: (err?: unknown) => void) => unknown }> };
}

async function invoke(router: unknown, method: string, path: string, opts: { params?: Record<string, string>; body?: unknown } = {}) {
  const stack = (router as { stack?: RouteLayer[] }).stack ?? [];
  const layer = stack.find((l) => l.route?.path === path && l.route.methods[method.toLowerCase()]);
  if (!layer?.route) throw new Error(`${method} ${path} not found`);
  let status = 200;
  let respBody: unknown;
  let sent = false;
  const req = {
    method: method.toUpperCase(),
    params: opts.params ?? {},
    query: {},
    body: opts.body ?? {},
    headers: { authorization: "Bearer test-token" },
    store: { id: "00000000-0000-4000-8000-000000000001" },
    log: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
  };
  const res = {
    status(c: number) { status = c; return this; },
    json(p: unknown) { respBody = p; sent = true; return this; },
  };
  for (const h of layer.route.stack) {
    if (sent) break;
    let nextCalled = false;
    await h.handle(req, res, () => { nextCalled = true; });
    if (!nextCalled && !sent) break;
  }
  return { status, body: respBody };
}

const B1 = "22222222-2222-4222-8222-222222222222";
const B2 = "33333333-3333-4333-8333-333333333333";

beforeEach(() => vi.clearAllMocks());

describe("API-007 & CAT-025: atomic brand reorder and duplicate RPC routes", () => {
  it("PATCH /admin/brands/reorder delegates to admin_reorder_brands and handles ST018/500 cleanly", async () => {
    mocks.mockAdmin = {
      from: () => ({ select: () => withStoreEq(Promise.resolve({ data: [{ id: B1 }, { id: B2 }], error: null })) }),
      rpc: async () => ({ data: null, error: null }),
    };
    const ok = await invoke(brandsRouter, "PATCH", "/admin/brands/reorder", { body: { ids: [B2, B1] } });
    expect(ok.status).toBe(200);
    expect(mocks.writeAuditSpy).toHaveBeenCalledWith(expect.objectContaining({ action: "reorder_brands" }));

    mocks.mockAdmin = {
      from: () => ({ select: () => withStoreEq(Promise.resolve({ data: [{ id: B1 }, { id: B2 }], error: null })) }),
      rpc: async () => ({ data: null, error: { code: "ST018", message: "mismatch" } }),
    };
    const mismatch = await invoke(brandsRouter, "PATCH", "/admin/brands/reorder", { body: { ids: [B2, B1] } });
    expect(mismatch.status).toBe(400);
  });

  it("POST /admin/products/:id/duplicate maps ST016->404 and supports repeat duplicates + T1 SKU conflicts", async () => {
    mocks.mockAdmin = { rpc: async () => ({ data: null, error: { code: "ST016", message: "Product not found" } }) };
    const r404 = await invoke(productsRouter, "POST", "/admin/products/:id/duplicate", { params: { id: "missing" } });
    expect(r404.status).toBe(404);

    let seq = 0;
    mocks.mockAdmin = { rpc: async () => ({ data: `dup-${++seq}`, error: null }) };
    const first = await invoke(productsRouter, "POST", "/admin/products/:id/duplicate", { params: { id: "src-1" } });
    const second = await invoke(productsRouter, "POST", "/admin/products/:id/duplicate", { params: { id: "src-1" } });
    expect(first.status).toBe(201);
    expect(second.status).toBe(201);
    expect(first.body).toEqual({ id: "dup-1" });
    expect(second.body).toEqual({ id: "dup-2" });

    mocks.mockAdmin = {
      rpc: async () => ({ data: null, error: { code: "23505", message: "duplicate key value violates unique constraint \"products_store_sku_key\"" } }),
    };
    const conflict = await invoke(productsRouter, "POST", "/admin/products/:id/duplicate", { params: { id: "src-1" } });
    expect(conflict.status).toBe(409);
    expect(conflict.body).toEqual({ error: "This SKU is already in use.", code: "products_sku_key" });
  });
});
