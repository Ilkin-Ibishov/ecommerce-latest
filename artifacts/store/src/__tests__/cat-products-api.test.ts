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

vi.mock("../../../api-server/src/lib/audit", () => ({
  writeAudit: mocks.writeAuditSpy,
}));

vi.mock("../../../api-server/src/lib/rpc", () => ({
  setProductStockSafe: mocks.setProductStockSafeSpy,
}));

interface RouteLayer {
  route?: {
    path: string;
    methods: Record<string, boolean>;
    stack: Array<{ handle: (req: unknown, res: unknown, next: (err?: unknown) => void) => unknown }>;
  };
}

export async function invokeRoute(
  router: unknown,
  opts: {
    method: string;
    path: string;
    params?: Record<string, string>;
    query?: Record<string, string>;
    body?: unknown;
    headers?: Record<string, string>;
  },
): Promise<{ status: number; body: unknown }> {
  const stack = ((router as { stack?: RouteLayer[] }).stack ?? []);
  const m = opts.method.toLowerCase();
  const layer = stack.find((l) => l.route?.path === opts.path && l.route.methods[m]);
  if (!layer?.route) {
    throw new Error(`Route not found: ${opts.method} ${opts.path}`);
  }

  let statusCode = 200;
  let responseBody: unknown = undefined;
  let sent = false;

  const req = {
    method: opts.method.toUpperCase(),
    params: opts.params ?? {},
    query: opts.query ?? {},
    body: opts.body ?? {},
    headers: opts.headers ?? {},
    log: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
  };

  const res = {
    status(code: number) {
      statusCode = code;
      return this;
    },
    json(payload: unknown) {
      responseBody = payload;
      sent = true;
      return this;
    },
    send(payload: unknown) {
      responseBody = payload;
      sent = true;
      return this;
    },
  };

  for (const handlerLayer of layer.route.stack) {
    if (sent) break;
    let nextCalled = false;
    let nextErr: unknown = undefined;
    await handlerLayer.handle(req, res, (err?: unknown) => {
      nextCalled = true;
      nextErr = err;
    });
    if (nextErr) throw nextErr;
    if (!nextCalled && !sent) break;
  }

  return { status: statusCode, body: responseBody };
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe("CAT-002 API: PATCH /admin/products/:id/price", () => {
  it("updates only products.price and default variant price, leaving all other tables untouched", async () => {
    const touchedTables: string[] = [];
    const productUpdates: unknown[] = [];
    const variantUpdates: unknown[] = [];

    mocks.mockAdmin = {
      from: (table: string) => {
        touchedTables.push(table);
        if (table === "products") {
          return {
            update: (payload: unknown) => {
              productUpdates.push(payload);
              return {
                eq: () => ({
                  select: async () => ({ data: [{ id: "p-1" }], error: null }),
                }),
              };
            },
          };
        }
        if (table === "product_variants") {
          return {
            update: (payload: unknown) => {
              variantUpdates.push(payload);
              return {
                eq: () => ({
                  eq: async () => ({ error: null }),
                }),
              };
            },
          };
        }
        throw new Error(`Unexpected table touched: ${table}`);
      },
    };

    const res = await invokeRoute(productsRouter, {
      method: "PATCH",
      path: "/admin/products/:id/price",
      params: { id: "p-1" },
      body: { price: 129.5 },
    });

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ success: true, price: 129.5 });
    expect(touchedTables).toEqual(["products", "product_variants"]);
    expect(productUpdates).toEqual([{ price: 129.5 }]);
    expect(variantUpdates).toEqual([{ price: 129.5 }]);
    expect(mocks.writeAuditSpy).toHaveBeenCalledWith(
      expect.objectContaining({ action: "update_product_price", entityId: "p-1", details: { price: 129.5 } }),
    );
  });

  it("returns 404 when product does not exist and writes no audit row", async () => {
    mocks.mockAdmin = {
      from: (table: string) => {
        if (table === "products") {
          return {
            update: () => ({
              eq: () => ({
                select: async () => ({ data: [], error: null }),
              }),
            }),
          };
        }
        throw new Error(`Unexpected table touched: ${table}`);
      },
    };

    const res = await invokeRoute(productsRouter, {
      method: "PATCH",
      path: "/admin/products/:id/price",
      params: { id: "missing-id" },
      body: { price: 10 },
    });

    expect(res.status).toBe(404);
    expect(mocks.writeAuditSpy).not.toHaveBeenCalled();
  });

  it("rejects negative prices with 400", async () => {
    const res = await invokeRoute(productsRouter, {
      method: "PATCH",
      path: "/admin/products/:id/price",
      params: { id: "p-1" },
      body: { price: -5 },
    });
    expect(res.status).toBe(400);
    expect(mocks.writeAuditSpy).not.toHaveBeenCalled();
  });
});
