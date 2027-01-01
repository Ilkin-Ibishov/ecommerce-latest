import { describe, it, expect, vi, beforeEach } from "vitest";
import productsRouter from "../../src/routes/admin/products";

const mocks = vi.hoisted(() => ({
  mockAdmin: null as unknown,
  mockUser: { id: "admin-1" },
  writeAuditSpy: vi.fn(),
  setProductStockSafeSpy: vi.fn(),
}));

// #538: the routes moved to requireTeam + guard(); requireTeam runs this file's requireAdmin mock (helpers/team-mock).
vi.mock("../../src/middlewares/requireTeam", async (importOriginal) => (await import("./helpers/team-mock"))
  .teamMock(await importOriginal(), (await import("../../src/middlewares/requireAdmin")).requireAdmin));
vi.mock("../../src/middlewares/requireAdmin", () => ({
  requireAdmin: (req: Record<string, unknown>, _res: unknown, next: () => void) => {
    req.admin = mocks.mockAdmin;
    req.user = mocks.mockUser;
    next();
  },
}));
vi.mock("../../src/middlewares/enforceQuota", () => ({
  enforceQuota: () => (_req: unknown, _res: unknown, next: () => void) => next(),
}));
vi.mock("../../src/lib/audit", () => ({ writeAudit: mocks.writeAuditSpy }));
vi.mock("../../src/lib/rpc", () => ({ setProductStockSafe: mocks.setProductStockSafeSpy }));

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
    // #651: the first "products" is the read of the old price for the log (it has no select here, so it is skipped).
    expect(touched).toEqual(["products", "product_variants", "products"]);
    expect(varUpdates).toEqual([{ price: 129.5 }]);
    expect(prodUpdates).toEqual([{ price: 129.5 }]);
    expect(mocks.writeAuditSpy).toHaveBeenCalledWith(expect.objectContaining({ action: "update_product_price", entityId: "p-1" }));
  });

  it("keeps the sale on when a new original_price comes without is_on_sale (#785)", async () => {
    const prodUpdates: unknown[] = [];
    mocks.mockAdmin = {
      from: (table: string) => {
        if (table === "product_variants") {
          return { update: () => ({ eq: () => ({ eq: () => ({ select: async () => ({ data: [{ id: "v-1" }], error: null }) }) }) }) };
        }
        return {
          select: () => { const q: Record<string, unknown> = { maybeSingle: async () => ({ data: { price: 15, original_price: 20, is_on_sale: true }, error: null }) }; q.eq = () => q; return q; },
          update: (p: unknown) => { prodUpdates.push(p); return { eq: () => ({ select: async () => ({ data: [{ id: "p-1" }], error: null }) }) }; },
        };
      },
    };
    expect((await invokeRoute(productsRouter, { method: "PATCH", path: "/admin/products/:id/price", params: { id: "p-1" }, body: { price: 22, original_price: 30 } })).status).toBe(200);
    expect(prodUpdates).toEqual([{ price: 22, original_price: 30, is_on_sale: true }]);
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
        if (t === "product_variants") return { select: () => ({ eq: () => ({ is: async () => ({ data: [{ id: "v-1" }, { id: "v-2" }], error: null }) }) }) };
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
        if (t === "product_variants") return { select: () => ({ eq: () => ({ is: async () => ({ data: [{ id: "v-only", sku: null, on_hand: 0 }], error: null }) }) }) };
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

describe("S4 API: PATCH /admin/products/:id/stock write-off reasons and cost check (rules §3, #321)", () => {
  const single = (cost: unknown) => ({
    from: (t: string) => {
      if (t === "product_variants") return { select: () => ({ eq: () => ({ is: async () => ({ data: [{ id: "v-1", sku: "S-1", on_hand: 5 }], error: null }) }) }) };
      if (t === "variant_costs") return { select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: cost, error: null }) }) }) };
      throw new Error(`Unexpected table: ${t}`);
    },
  });
  const call = (body: unknown) => invokeRoute(productsRouter, { method: "PATCH", path: "/admin/products/:id/stock", params: { id: "p-1" }, body });

  it("refuses a write-off with no reason or with a theft reason", async () => {
    mocks.mockAdmin = single(null);
    expect((await call({ stock: 3, reason: "damage_write_off" })).body).toEqual({ error: "write_off_reason_required" });
    expect((await call({ stock: 3, reason: "damage_write_off", write_off_reason: "theft" })).status).toBe(400);
    expect(mocks.setProductStockSafeSpy).not.toHaveBeenCalled();
  });

  it("stores the reason code at the start of the note", async () => {
    mocks.mockAdmin = single(null);
    mocks.setProductStockSafeSpy.mockResolvedValueOnce({ data: 3, error: null });
    const res = await call({ stock: 3, reason: "damage_write_off", write_off_reason: "expired", note: " shelf 2 " });
    expect(res.status).toBe(200);
    expect(mocks.setProductStockSafeSpy).toHaveBeenCalledWith(expect.anything(), "p-1", 3, "admin-1", "damage_write_off", "expired: shelf 2");
  });

  it("refuses units in when the item has no cost and names the item (ST060)", async () => {
    mocks.mockAdmin = single({ cost_is_free: false, opening_cost: null, avg_cost: 0, cost_price: null });
    const res = await call({ stock: 9, reason: "manual_adjustment" });
    expect(res.status).toBe(400);
    expect(res.body).toEqual({ error: "cost_required", code: "ST060", items: [{ variant_id: "v-1", sku: "S-1", title: null }] });
    expect(mocks.setProductStockSafeSpy).not.toHaveBeenCalled();
  });
});
