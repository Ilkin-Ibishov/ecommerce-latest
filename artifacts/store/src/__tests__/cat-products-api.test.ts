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

describe("CAT-003 API: GET /admin/products aggregates variant on_hand, filters and sorts", () => {
  function makeListAdmin(rows: Array<Record<string, unknown>>, lowSignalRows: Array<{ product_id: string }> = []) {
    let selectedCols = "";
    const inCalls: Array<{ col: string; vals: unknown[] }> = [];

    const makeChain = () => {
      const chain: Record<string, unknown> = {
        ilike: () => chain,
        eq: () => chain,
        in: (col: string, vals: unknown[]) => {
          inCalls.push({ col, vals });
          return chain;
        },
        order: () => chain,
        range: async () => ({ data: rows, count: rows.length, error: null }),
        then: (resolve: (val: unknown) => unknown) =>
          Promise.resolve({ data: rows, count: rows.length, error: null }).then(resolve),
      };
      return chain;
    };

    const admin = {
      from: (table: string) => {
        if (table !== "products") throw new Error(`Unexpected table: ${table}`);
        return {
          select: (cols: string) => {
            selectedCols = cols;
            return makeChain();
          },
        };
      },
      rpc: async (fn: string) => {
        if (fn === "get_low_stock_signals") {
          return { data: lowSignalRows, error: null };
        }
        throw new Error(`Unexpected rpc: ${fn}`);
      },
    };

    return {
      admin,
      getSelectedCols: () => selectedCols,
      inCalls,
    };
  }

  it("sums product_variants.on_hand, computes variant_count, and never selects legacy products.stock", async () => {
    const mock = makeListAdmin([
      {
        id: "p-1",
        slug: "phone",
        sku: "PH-1",
        price: 500,
        is_featured: false,
        is_on_sale: false,
        is_deal_of_day: false,
        brand: "Acme",
        sort_order: 1,
        product_images: [],
        product_translations: [{ lang_code: "az", title: "Phone" }],
        product_categories: [],
        product_variants: [
          { id: "v-1", on_hand: 3, is_default: true },
          { id: "v-2", on_hand: 4, is_default: false },
        ],
      },
    ]);
    mocks.mockAdmin = mock.admin;

    const res = await invokeRoute(productsRouter, {
      method: "GET",
      path: "/admin/products",
      query: { page: "1", pageSize: "25" },
    });

    expect(res.status).toBe(200);
    expect(mock.getSelectedCols()).not.toMatch(/\bstock\b/);
    const body = res.body as { products: Array<{ id: string; on_hand: number; variant_count: number }>; total: number };
    expect(body.total).toBe(1);
    expect(body.products[0]).toMatchObject({ id: "p-1", on_hand: 7, variant_count: 2 });
  });

  it("filters out_of_stock by real summed variant on_hand === 0 and sorts by real on_hand", async () => {
    const mock = makeListAdmin([
      {
        id: "p-zero",
        slug: "zero",
        sku: null,
        price: 10,
        is_featured: false,
        is_on_sale: false,
        is_deal_of_day: false,
        brand: null,
        sort_order: 1,
        product_images: [],
        product_translations: [],
        product_categories: [],
        product_variants: [{ id: "v-z", on_hand: 0 }],
      },
      {
        id: "p-low",
        slug: "low",
        sku: null,
        price: 20,
        is_featured: false,
        is_on_sale: false,
        is_deal_of_day: false,
        brand: null,
        sort_order: 2,
        product_images: [],
        product_translations: [],
        product_categories: [],
        product_variants: [{ id: "v-l", on_hand: 2 }],
      },
      {
        id: "p-high",
        slug: "high",
        sku: null,
        price: 30,
        is_featured: false,
        is_on_sale: false,
        is_deal_of_day: false,
        brand: null,
        sort_order: 3,
        product_images: [],
        product_translations: [],
        product_categories: [],
        product_variants: [{ id: "v-h1", on_hand: 10 }, { id: "v-h2", on_hand: 5 }],
      },
    ]);
    mocks.mockAdmin = mock.admin;

    const outRes = await invokeRoute(productsRouter, {
      method: "GET",
      path: "/admin/products",
      query: { flag: "out_of_stock" },
    });
    expect(outRes.status).toBe(200);
    expect((outRes.body as { products: Array<{ id: string }> }).products.map((p) => p.id)).toEqual(["p-zero"]);

    const sortedRes = await invokeRoute(productsRouter, {
      method: "GET",
      path: "/admin/products",
      query: { sort: "stock", dir: "desc" },
    });
    expect(sortedRes.status).toBe(200);
    expect((sortedRes.body as { products: Array<{ id: string; on_hand: number }> }).products.map((p) => [p.id, p.on_hand])).toEqual([
      ["p-high", 15],
      ["p-low", 2],
      ["p-zero", 0],
    ]);
  });

  it("filters low_stock using get_low_stock_signals RPC instead of hardcoded < 10", async () => {
    const mock = makeListAdmin(
      [
        {
          id: "p-signal",
          slug: "signal",
          sku: null,
          price: 20,
          is_featured: false,
          is_on_sale: false,
          is_deal_of_day: false,
          brand: null,
          sort_order: 1,
          product_images: [],
          product_translations: [],
          product_categories: [],
          product_variants: [{ id: "v-s", on_hand: 12 }],
        },
      ],
      [{ product_id: "p-signal" }],
    );
    mocks.mockAdmin = mock.admin;

    const res = await invokeRoute(productsRouter, {
      method: "GET",
      path: "/admin/products",
      query: { flag: "low_stock" },
    });
    expect(res.status).toBe(200);
    expect(mock.inCalls).toEqual([{ col: "id", vals: ["p-signal"] }]);
    expect((res.body as { products: Array<{ id: string }> }).products.map((p) => p.id)).toEqual(["p-signal"]);
  });
});

describe("CAT-004 API: PATCH /admin/products/:id/stock refuses multi-variant products", () => {
  it("returns 409 and posts no movement when product has more than one variant", async () => {
    mocks.mockAdmin = {
      from: (table: string) => {
        if (table === "product_variants") {
          return {
            select: () => ({
              eq: async () => ({ data: [{ id: "v-1" }, { id: "v-2" }], error: null }),
            }),
          };
        }
        throw new Error(`Unexpected table: ${table}`);
      },
    };

    const res = await invokeRoute(productsRouter, {
      method: "PATCH",
      path: "/admin/products/:id/stock",
      params: { id: "p-multi" },
      body: { stock: 12, reason: "manual_adjustment" },
    });

    expect(res.status).toBe(409);
    expect(mocks.setProductStockSafeSpy).not.toHaveBeenCalled();
    expect(mocks.writeAuditSpy).not.toHaveBeenCalled();
  });

  it("allows stock adjustment on a single-variant product", async () => {
    mocks.mockAdmin = {
      from: (table: string) => {
        if (table === "product_variants") {
          return {
            select: () => ({
              eq: async () => ({ data: [{ id: "v-only" }], error: null }),
            }),
          };
        }
        throw new Error(`Unexpected table: ${table}`);
      },
    };
    mocks.setProductStockSafeSpy.mockResolvedValueOnce({ data: 12, error: null });

    const res = await invokeRoute(productsRouter, {
      method: "PATCH",
      path: "/admin/products/:id/stock",
      params: { id: "p-single" },
      body: { stock: 12, reason: "manual_adjustment" },
    });

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ success: true, stock: 12 });
    expect(mocks.setProductStockSafeSpy).toHaveBeenCalledWith(
      mocks.mockAdmin,
      "p-single",
      12,
      "admin-1",
      "manual_adjustment",
      undefined,
    );
  });
});

describe("CAT-005 API: product delete checks FK errors, 404, per-id bulk reporting, and audit", () => {
  it("DELETE /admin/products/:id returns 409 and writes no audit row when FK 23503 blocks delete", async () => {
    mocks.mockAdmin = {
      from: (table: string) => {
        if (table === "products") {
          return {
            delete: () => ({
              eq: () => ({
                select: async () => ({
                  data: null,
                  error: { code: "23503", message: "violates foreign key constraint stock_movements_variant_id_fkey" },
                }),
              }),
            }),
          };
        }
        throw new Error(`Unexpected table: ${table}`);
      },
    };

    const res = await invokeRoute(productsRouter, {
      method: "DELETE",
      path: "/admin/products/:id",
      params: { id: "p-history" },
    });

    expect(res.status).toBe(409);
    expect((res.body as { error: string }).error).toMatch(/stock or sales history/i);
    expect(mocks.writeAuditSpy).not.toHaveBeenCalled();
  });

  it("DELETE /admin/products/:id returns 404 when row does not exist and writes no audit row", async () => {
    mocks.mockAdmin = {
      from: () => ({
        delete: () => ({
          eq: () => ({
            select: async () => ({ data: [], error: null }),
          }),
        }),
      }),
    };

    const res = await invokeRoute(productsRouter, {
      method: "DELETE",
      path: "/admin/products/:id",
      params: { id: "p-missing" },
    });

    expect(res.status).toBe(404);
    expect(mocks.writeAuditSpy).not.toHaveBeenCalled();
  });

  it("DELETE /admin/products/bulk reports per-id deleted and failed for mixed products and audits only deleted", async () => {
    mocks.mockAdmin = {
      from: () => ({
        delete: () => ({
          eq: (_col: string, id: string) => ({
            select: async () => {
              if (id === "p-history") {
                return { data: null, error: { code: "23503", message: "FK violation" } };
              }
              return { data: [{ id }], error: null };
            },
          }),
        }),
      }),
    };

    const res = await invokeRoute(productsRouter, {
      method: "DELETE",
      path: "/admin/products/bulk",
      body: { ids: ["p-ok", "p-history"] },
    });

    expect(res.status).toBe(207);
    const body = res.body as { deleted: string[]; failed: Array<{ id: string }>; count: number };
    expect(body.deleted).toEqual(["p-ok"]);
    expect(body.count).toBe(1);
    expect(body.failed.map((f) => f.id)).toEqual(["p-history"]);
    expect(mocks.writeAuditSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        action: "bulk_delete_products",
        details: expect.objectContaining({ ids: ["p-ok"], failed_count: 1 }),
      }),
    );
  });

  it("DELETE /admin/products/bulk returns 409 and skips audit when all deletes are blocked", async () => {
    mocks.mockAdmin = {
      from: () => ({
        delete: () => ({
          eq: () => ({
            select: async () => ({ data: null, error: { code: "23503", message: "FK violation" } }),
          }),
        }),
      }),
    };

    const res = await invokeRoute(productsRouter, {
      method: "DELETE",
      path: "/admin/products/bulk",
      body: { ids: ["p-1", "p-2"] },
    });

    expect(res.status).toBe(409);
    expect((res.body as { deleted: string[]; count: number }).deleted).toEqual([]);
    expect((res.body as { deleted: string[]; count: number }).count).toBe(0);
    expect(mocks.writeAuditSpy).not.toHaveBeenCalled();
  });
});

describe("CAT-006 API: PATCH /admin/products/:id preserves product_images when images is omitted", () => {
  it("does not delete or re-insert product_images when images key is absent from PATCH body", async () => {
    const touchedTables: string[] = [];

    mocks.mockAdmin = {
      from: (table: string) => {
        touchedTables.push(table);
        if (table === "product_images") {
          throw new Error("product_images must not be touched when images is omitted");
        }
        if (table === "products") {
          return {
            update: () => ({
              eq: () => ({
                select: async () => ({ data: [{ id: "p-1" }], error: null }),
              }),
            }),
          };
        }
        if (table === "product_variants") {
          return {
            select: () => ({
              eq: () => ({
                eq: () => ({
                  maybeSingle: async () => ({ data: { id: "v-1" }, error: null }),
                }),
              }),
            }),
            update: () => ({
              eq: async () => ({ error: null }),
            }),
          };
        }
        if (table === "variant_costs") {
          return {
            select: () => ({
              eq: () => ({
                maybeSingle: async () => ({ data: { variant_id: "v-1" }, error: null }),
              }),
            }),
          };
        }
        return {
          delete: () => ({ eq: async () => ({ error: null }) }),
          insert: async () => ({ error: null }),
        };
      },
    };

    const res = await invokeRoute(productsRouter, {
      method: "PATCH",
      path: "/admin/products/:id",
      params: { id: "p-1" },
      body: {
        slug: "sample",
        price: 55,
        translations: [{ lang_code: "az", title: "Updated Title" }],
      },
    });

    expect(res.status).toBe(200);
    expect(touchedTables).not.toContain("product_images");
  });
});
