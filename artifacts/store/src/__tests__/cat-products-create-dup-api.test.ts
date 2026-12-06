import { describe, it, expect, vi, beforeEach } from "vitest";
import productsRouter from "../../../api-server/src/routes/admin/products";

const mocks = vi.hoisted(() => ({
  mockAdmin: null as unknown,
  mockUser: { id: "admin-1" },
  writeAuditSpy: vi.fn(),
}));

vi.mock("../../../api-server/src/middlewares/requireAdmin", () => ({
  requireAdmin: (req: Record<string, unknown>, _res: unknown, next: () => void) => {
    req.admin = mocks.mockAdmin;
    req.user = mocks.mockUser;
    next();
  },
}));
vi.mock("../../../api-server/src/middlewares/enforceQuota", () => ({
  enforceQuota: () => (_req: unknown, _res: unknown, next: () => void) => next(),
}));
vi.mock("../../../api-server/src/lib/audit", () => ({ writeAudit: mocks.writeAuditSpy }));
vi.mock("../../../api-server/src/lib/rpc", () => ({ setProductStockSafe: vi.fn() }));

interface RouteLayer {
  route?: { path: string; methods: Record<string, boolean>; stack: Array<{ handle: (req: unknown, res: unknown, next: (err?: unknown) => void) => unknown }> };
}

async function invoke(method: string, path: string, opts: { params?: Record<string, string>; body?: unknown } = {}) {
  const stack = (productsRouter as unknown as { stack?: RouteLayer[] }).stack ?? [];
  const layer = stack.find((l) => l.route?.path === path && l.route.methods[method.toLowerCase()]);
  if (!layer?.route) throw new Error(`${method} ${path} not found`);
  let status = 200;
  let body: unknown;
  let sent = false;
  const req = { method, params: opts.params ?? {}, query: {}, body: opts.body ?? {}, headers: {}, log: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } };
  const res = { status(c: number) { status = c; return this; }, json(p: unknown) { body = p; sent = true; return this; } };
  for (const h of layer.route.stack) {
    if (sent) break;
    let nextCalled = false;
    await h.handle(req, res, () => { nextCalled = true; });
    if (!nextCalled && !sent) break;
  }
  return { status, body };
}

beforeEach(() => vi.clearAllMocks());

describe("CAT-007 API: create, bulk-flag, and duplicate error handling", () => {
  it("POST /admin/products deletes orphan product if default variant insert fails", async () => {
    const deletedIds: string[] = [];
    mocks.mockAdmin = {
      from: (t: string) => {
        if (t === "products") {
          return {
            insert: () => ({ select: () => ({ single: async () => ({ data: { id: "orphan-1" }, error: null }) }) }),
            delete: () => ({ eq: async (_c: string, id: string) => { deletedIds.push(id); return { error: null }; } }),
          };
        }
        if (t === "product_variants") {
          return { insert: () => ({ select: () => ({ single: async () => ({ data: null, error: { code: "23505", message: "dup sku" } }) }) }) };
        }
        throw new Error(`Unexpected table: ${t}`);
      },
    };
    const res = await invoke("POST", "/admin/products", { body: { slug: "new-prod", price: 25, initial_quantity: 5 } });
    expect(res.status).toBe(409);
    expect(deletedIds).toEqual(["orphan-1"]);
    expect(mocks.writeAuditSpy).not.toHaveBeenCalled();
  });

  it("PATCH /admin/products/bulk-flag returns 404 when 0 rows matched and 400 on DB error (skipping audit)", async () => {
    mocks.mockAdmin = {
      from: () => ({ update: () => ({ in: () => ({ select: async () => ({ data: [], error: null }) }) }) }),
    };
    const r404 = await invoke("PATCH", "/admin/products/bulk-flag", { body: { ids: ["p-missing"], field: "is_featured", value: true } });
    expect(r404.status).toBe(404);
    expect(mocks.writeAuditSpy).not.toHaveBeenCalled();

    mocks.mockAdmin = {
      from: () => ({ update: () => ({ in: () => ({ select: async () => ({ data: null, error: { code: "22P02", message: "bad uuid" } }) }) }) }),
    };
    const r400 = await invoke("PATCH", "/admin/products/bulk-flag", { body: { ids: ["bad"], field: "is_featured", value: true } });
    expect(r400.status).toBe(400);
    expect(mocks.writeAuditSpy).not.toHaveBeenCalled();
  });

  it("POST /admin/products/:id/duplicate cleans up orphan when variant fails and tolerates missing product_specs (42P01/PGRST205)", async () => {
    const srcProduct = {
      id: "src-1", slug: "src", sku: null, price: 10, is_on_sale: false, sort_order: 0, brand: null, original_price: null,
      product_translations: [], product_images: [], product_categories: [],
    };
    const deletedIds: string[] = [];
    mocks.mockAdmin = {
      from: (t: string) => {
        if (t === "products") {
          return {
            select: () => ({ eq: () => ({ single: async () => ({ data: srcProduct, error: null }) }) }),
            insert: () => ({ select: () => ({ single: async () => ({ data: { id: "dup-1" }, error: null }) }) }),
            delete: () => ({ eq: async (_c: string, id: string) => { deletedIds.push(id); return { error: null }; } }),
          };
        }
        if (t === "product_specs") return { select: () => ({ eq: () => ({ order: async () => ({ data: null, error: { code: "42P01", message: "missing" } }) }) }) };
        if (t === "product_variants") return { insert: () => ({ select: () => ({ single: async () => ({ data: null, error: { code: "23505", message: "dup" } }) }) }) };
        throw new Error(`Unexpected table: ${t}`);
      },
    };
    const failRes = await invoke("POST", "/admin/products/:id/duplicate", { params: { id: "src-1" } });
    expect(failRes.status).toBe(409);
    expect(deletedIds).toEqual(["dup-1"]);

    // Now succeed when product_specs returns PGRST205
    mocks.mockAdmin = {
      from: (t: string) => {
        if (t === "products") {
          return {
            select: () => ({ eq: () => ({ single: async () => ({ data: srcProduct, error: null }) }) }),
            insert: () => ({ select: () => ({ single: async () => ({ data: { id: "dup-2" }, error: null }) }) }),
          };
        }
        if (t === "product_specs") return { select: () => ({ eq: () => ({ order: async () => ({ data: null, error: { code: "PGRST205", message: "no table" } }) }) }) };
        if (t === "product_variants") return { insert: () => ({ select: () => ({ single: async () => ({ data: { id: "v-2" }, error: null }) }) }) };
        return { insert: async () => ({ error: null }) };
      },
    };
    const okRes = await invoke("POST", "/admin/products/:id/duplicate", { params: { id: "src-1" } });
    expect(okRes.status).toBe(201);
    expect(okRes.body).toEqual({ id: "dup-2" });
  });
});
