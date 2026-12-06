import { describe, it, expect, vi, beforeEach } from "vitest";
import inventoryRouter from "../../../api-server/src/routes/inventory";

const mocks = vi.hoisted(() => ({
  role: "staff" as "admin" | "staff",
  userId: "user-1",
  mockAdmin: null as unknown,
  writeAuditSpy: vi.fn(),
}));

vi.mock("../../../api-server/src/lib/supabase", () => ({
  getSupabase: () => ({
    auth: {
      getUser: async () => ({ data: { user: { id: mocks.userId } } }),
    },
  }),
  getAdminSupabase: () => ({
    from: (table: string) => {
      if (table === "users") {
        return {
          select: () => ({
            eq: () => ({
              single: async () => ({ data: { role: mocks.role }, error: null }),
            }),
          }),
        };
      }
      return (mocks.mockAdmin as { from: (t: string) => unknown }).from(table);
    },
  }),
}));

vi.mock("../../../api-server/src/lib/audit", () => ({
  writeAudit: mocks.writeAuditSpy,
}));

interface RouteLayer {
  route?: {
    path: string;
    methods: Record<string, boolean>;
    stack: Array<{ handle: (req: unknown, res: unknown, next: (err?: unknown) => void) => unknown }>;
  };
}

async function invokeRoute(
  router: unknown,
  opts: { method: string; path: string; params?: Record<string, string>; body?: unknown },
): Promise<{ status: number; body: unknown }> {
  const stack = ((router as { stack?: RouteLayer[] }).stack ?? []);
  const m = opts.method.toLowerCase();
  const layer = stack.find((l) => l.route?.path === opts.path && l.route.methods[m]);
  if (!layer?.route) throw new Error(`Route not found: ${opts.method} ${opts.path}`);

  let statusCode = 200;
  let responseBody: unknown = undefined;
  let sent = false;
  const req = {
    method: opts.method.toUpperCase(),
    params: opts.params ?? {},
    query: {},
    body: opts.body ?? {},
    headers: { authorization: "Bearer test-token" },
    log: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
  };
  const res = {
    status(code: number) { statusCode = code; return this; },
    json(payload: unknown) { responseBody = payload; sent = true; return this; },
    send(payload: unknown) { responseBody = payload; sent = true; return this; },
  };
  for (const h of layer.route.stack) {
    if (sent) break;
    let nextCalled = false;
    let nextErr: unknown = undefined;
    await h.handle(req, res, (err?: unknown) => { nextCalled = true; nextErr = err; });
    if (nextErr) throw nextErr;
    if (!nextCalled && !sent) break;
  }
  return { status: statusCode, body: responseBody };
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe("CAT-008: staff cannot create priced variants or post opening-balance stock", () => {
  it("staff token on POST /admin/products/:id/variants with initial_quantity: 5 returns 403 and inserts no stock_movements", async () => {
    mocks.role = "staff";
    const insertedTables: string[] = [];
    mocks.mockAdmin = {
      from: (table: string) => {
        insertedTables.push(table);
        throw new Error(`Staff variant creation must be blocked before touching ${table}`);
      },
    };

    const res = await invokeRoute(inventoryRouter, {
      method: "POST",
      path: "/admin/products/:id/variants",
      params: { id: "prod-1" },
      body: { sku: "S-1", price: 10, initial_quantity: 5 },
    });

    expect(res.status).toBe(403);
    expect(insertedTables).toEqual([]);
    expect(mocks.writeAuditSpy).not.toHaveBeenCalled();
  });

  it("staff token cannot create a variant with a price (403), while an admin token can (201)", async () => {
    mocks.role = "staff";
    mocks.mockAdmin = {
      from: (table: string) => {
        throw new Error(`Unexpected DB write by staff on ${table}`);
      },
    };

    const staffRes = await invokeRoute(inventoryRouter, {
      method: "POST",
      path: "/admin/products/:id/variants",
      params: { id: "prod-1" },
      body: { sku: "CHEAP", price: 1 },
    });
    expect(staffRes.status).toBe(403);

    // Admin succeeds
    mocks.role = "admin";
    const inserted: string[] = [];
    mocks.mockAdmin = {
      from: (table: string) => {
        inserted.push(table);
        if (table === "product_variants") {
          return {
            insert: () => ({
              select: () => ({
                single: async () => ({ data: { id: "var-new" }, error: null }),
              }),
            }),
          };
        }
        return {
          insert: async () => ({ error: null }),
        };
      },
    };

    const adminRes = await invokeRoute(inventoryRouter, {
      method: "POST",
      path: "/admin/products/:id/variants",
      params: { id: "prod-1" },
      body: { sku: "ADMIN-VAR", price: 99, initial_quantity: 5, cost_price: 40 },
    });

    expect(adminRes.status).toBe(201);
    expect(adminRes.body).toEqual({ id: "var-new" });
    expect(inserted).toEqual(["product_variants", "variant_costs", "stock_movements"]);
    expect(mocks.writeAuditSpy).toHaveBeenCalledWith(
      expect.objectContaining({ action: "create_variant", entityId: "var-new" }),
    );
  });

  it("staff token cannot change is_default on PATCH /admin/variants/:id (403)", async () => {
    mocks.role = "staff";
    mocks.mockAdmin = {
      from: (table: string) => {
        throw new Error(`Unexpected DB write on ${table}`);
      },
    };

    const res = await invokeRoute(inventoryRouter, {
      method: "PATCH",
      path: "/admin/variants/:id",
      params: { id: "var-1" },
      body: { is_default: true },
    });

    expect(res.status).toBe(403);
    expect(mocks.writeAuditSpy).not.toHaveBeenCalled();
  });

  it("staff token cannot change price on PATCH /admin/variants/:id (403), while admin can (200)", async () => {
    mocks.role = "staff";
    mocks.mockAdmin = {
      from: (table: string) => {
        throw new Error(`Unexpected DB write on ${table}`);
      },
    };

    const staffRes = await invokeRoute(inventoryRouter, {
      method: "PATCH",
      path: "/admin/variants/:id",
      params: { id: "var-1" },
      body: { price: 12 },
    });
    expect(staffRes.status).toBe(403);
    expect(mocks.writeAuditSpy).not.toHaveBeenCalled();

    mocks.role = "admin";
    const updates: unknown[] = [];
    mocks.mockAdmin = {
      from: (table: string) => {
        if (table === "product_variants") {
          return {
            update: (payload: unknown) => {
              updates.push(payload);
              return {
                eq: () => ({
                  select: async () => ({ data: [{ id: "var-1" }], error: null }),
                }),
              };
            },
          };
        }
        throw new Error(`Unexpected table: ${table}`);
      },
    };

    const adminRes = await invokeRoute(inventoryRouter, {
      method: "PATCH",
      path: "/admin/variants/:id",
      params: { id: "var-1" },
      body: { price: 25 },
    });
    expect(adminRes.status).toBe(200);
    expect(updates).toEqual([{ price: 25 }]);
    expect(mocks.writeAuditSpy).toHaveBeenCalledWith(
      expect.objectContaining({ action: "update_variant", entityId: "var-1" }),
    );
  });

  it("admin POST /admin/products/:id/variants cleans up orphan variant if stock_movements insert fails", async () => {
    mocks.role = "admin";
    const deletedVariantIds: string[] = [];
    mocks.mockAdmin = {
      from: (table: string) => {
        if (table === "product_variants") {
          return {
            insert: () => ({
              select: () => ({
                single: async () => ({ data: { id: "var-orphan" }, error: null }),
              }),
            }),
            delete: () => ({
              eq: async (_col: string, id: string) => {
                deletedVariantIds.push(id);
                return { error: null };
              },
            }),
          };
        }
        if (table === "variant_costs") {
          return { insert: async () => ({ error: null }) };
        }
        if (table === "stock_movements") {
          return { insert: async () => ({ error: { message: "movement failed" } }) };
        }
        throw new Error(`Unexpected table: ${table}`);
      },
    };

    const res = await invokeRoute(inventoryRouter, {
      method: "POST",
      path: "/admin/products/:id/variants",
      params: { id: "prod-1" },
      body: { sku: "FAIL-MOVE", price: 15, initial_quantity: 3 },
    });

    expect(res.status).toBe(400);
    expect(deletedVariantIds).toEqual(["var-orphan"]);
    expect(mocks.writeAuditSpy).not.toHaveBeenCalled();
  });
});
