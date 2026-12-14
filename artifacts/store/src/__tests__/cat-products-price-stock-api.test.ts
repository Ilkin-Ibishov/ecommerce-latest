import { describe, it, expect, vi, beforeEach } from "vitest";
import productsRouter from "../../../api-server/src/routes/admin/products";

const mocks = vi.hoisted(() => ({
  mockAdmin: null as unknown,
  mockUser: { id: "admin-1" },
  writeAuditSpy: vi.fn(),
  setProductStockSafeSpy: vi.fn(),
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
vi.mock("../../../api-server/src/lib/rpc", () => ({ setProductStockSafe: mocks.setProductStockSafeSpy }));

interface RouteLayer {
  route?: {
    path: string;
    methods: Record<string, boolean>;
    stack: Array<{ handle: (req: unknown, res: unknown, next: (err?: unknown) => void) => unknown }>;
  };
}

async function invokeRoute(router: unknown, opts: { method: string; path: string; params?: Record<string, string>; body?: unknown }) {
  const stack = (router as { stack?: RouteLayer[] }).stack ?? [];
  const layer = stack.find((l) => l.route?.path === opts.path && l.route.methods[opts.method.toLowerCase()]);
  if (!layer?.route) throw new Error(`Route not found: ${opts.method} ${opts.path}`);
  let statusCode = 200;
  let responseBody: unknown;
  let sent = false;
  const req = { method: opts.method.toUpperCase(), params: opts.params ?? {}, query: {}, body: opts.body ?? {}, headers: {}, log: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } };
  const res = {
    status(c: number) { statusCode = c; return this; },
    json(p: unknown) { responseBody = p; sent = true; return this; },
    send(p: unknown) { responseBody = p; sent = true; return this; },
  };
  for (const h of layer.route.stack) {
    if (sent) break;
    let nextCalled = false;
    let nextErr: unknown;
    await h.handle(req, res, (err?: unknown) => { nextCalled = true; nextErr = err; });
    if (nextErr) throw nextErr;
    if (!nextCalled && !sent) break;
  }
  return { status: statusCode, body: responseBody };
}

beforeEach(() => vi.clearAllMocks());

describe("CAT-002 API: PATCH /admin/products/:id/price", () => {
  it("updates default variant price then products.price, leaving other tables untouched", async () => {
    const touched: string[] = [];
    const prodUpdates: unknown[] = [];
    const varUpdates: unknown[] = [];
    mocks.mockAdmin = {
      from: (table: string) => {
        touched.push(table);
        if (table === "product_variants") {
          return {
            update: (p: unknown) => {
              varUpdates.push(p);
              return { eq: () => ({ eq: () => ({ select: async () => ({ data: [{ id: "v-1" }], error: null }) }) }) };
            },
          };
        }
        if (table === "products") {
          return {
            update: (p: unknown) => {
              prodUpdates.push(p);
              return { eq: () => ({ select: async () => ({ data: [{ id: "p-1" }], error: null }) }) };
            },
          };
        }
        throw new Error(`Unexpected table touched: ${table}`);
      },
    };
    const res = await invokeRoute(productsRouter, { method: "PATCH", path: "/admin/products/:id/price", params: { id: "p-1" }, body: { price: 129.5 } });
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ success: true, price: 129.5 });
    expect(touched).toEqual(["product_variants", "products"]);
    expect(varUpdates).toEqual([{ price: 129.5 }]);
    expect(prodUpdates).toEqual([{ price: 129.5 }]);
    expect(mocks.writeAuditSpy).toHaveBeenCalledWith(expect.objectContaining({ action: "update_product_price", entityId: "p-1" }));
  });

  it("returns 404 when default variant is missing without updating products or writing audit", async () => {
    mocks.mockAdmin = {
      from: (table: string) => {
        if (table === "product_variants") {
          return { update: () => ({ eq: () => ({ eq: () => ({ select: async () => ({ data: [], error: null }) }) }) }) };
        }
        throw new Error(`Unexpected table touched: ${table}`);
      },
    };
    const res = await invokeRoute(productsRouter, { method: "PATCH", path: "/admin/products/:id/price", params: { id: "missing" }, body: { price: 10 } });
    expect(res.status).toBe(404);
    expect(mocks.writeAuditSpy).not.toHaveBeenCalled();
  });

  it("rejects negative prices with 400", async () => {
    const res = await invokeRoute(productsRouter, { method: "PATCH", path: "/admin/products/:id/price", params: { id: "p-1" }, body: { price: -5 } });
    expect(res.status).toBe(400);
    expect(mocks.writeAuditSpy).not.toHaveBeenCalled();
  });
});

describe("CAT-004 API: PATCH /admin/products/:id/stock refuses multi-variant products", () => {
  it("returns 409 and posts no movement when product has >1 variant", async () => {
    mocks.mockAdmin = {
      from: (t: string) => {
        if (t === "product_variants") return { select: () => ({ eq: async () => ({ data: [{ id: "v-1" }, { id: "v-2" }], error: null }) }) };
        throw new Error(`Unexpected table: ${t}`);
      },
    };
    const res = await invokeRoute(productsRouter, { method: "PATCH", path: "/admin/products/:id/stock", params: { id: "p-multi" }, body: { stock: 12, reason: "manual_adjustment" } });
    expect(res.status).toBe(409);
    expect(mocks.setProductStockSafeSpy).not.toHaveBeenCalled();
    expect(mocks.writeAuditSpy).not.toHaveBeenCalled();
  });

  it("allows stock adjustment on a single-variant product", async () => {
    mocks.mockAdmin = {
      from: (t: string) => {
        if (t === "product_variants") return { select: () => ({ eq: async () => ({ data: [{ id: "v-only", sku: null, on_hand: 0 }], error: null }) }) };
        // #321: stock going up needs a known cost (intended change, S4 WP3).
        if (t === "variant_costs") return { select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { cost_is_free: false, opening_cost: null, avg_cost: 2, cost_price: null }, error: null }) }) }) };
        throw new Error(`Unexpected table: ${t}`);
      },
    };
    mocks.setProductStockSafeSpy.mockResolvedValueOnce({ data: 12, error: null });
    const res = await invokeRoute(productsRouter, { method: "PATCH", path: "/admin/products/:id/stock", params: { id: "p-single" }, body: { stock: 12, reason: "manual_adjustment" } });
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ success: true, stock: 12 });
  });
});
