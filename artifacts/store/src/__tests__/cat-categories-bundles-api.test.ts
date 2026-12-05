import { describe, it, expect, vi, beforeEach } from "vitest";
import categoriesRouter from "../../../api-server/src/routes/admin/categories";
import bundlesRouter from "../../../api-server/src/routes/admin/bundles";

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
    headers: {},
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

vi.mock("../../../api-server/src/middlewares/requireStaffOrAdmin", () => ({
  requireStaffOrAdmin: (req: Record<string, unknown>, _res: unknown, next: () => void) => {
    req.admin = mocks.mockAdmin;
    req.user = mocks.mockUser;
    req.userRole = "admin";
    next();
  },
  ownerOnly: (_req: unknown, _res: unknown, next: () => void) => next(),
}));

vi.mock("../../../api-server/src/lib/audit", () => ({
  writeAudit: mocks.writeAuditSpy,
}));

beforeEach(() => {
  vi.clearAllMocks();
});

describe("API-006 / API-007 (CAT): categories & bundles write error checks", () => {
  it("PATCH /admin/categories/:id returns 404 when category is not found", async () => {
    mocks.mockAdmin = {
      from: (table: string) => {
        if (table === "categories") {
          return {
            update: () => ({
              eq: () => ({
                select: async () => ({ data: [], error: null }),
              }),
            }),
          };
        }
        throw new Error(`Unexpected table: ${table}`);
      },
    };

    const res = await invokeRoute(categoriesRouter, {
      method: "PATCH",
      path: "/admin/categories/:id",
      params: { id: "missing-cat" },
      body: { slug: "phones", translations: [{ lang_code: "az", title: "Telefon" }] },
    });

    expect(res.status).toBe(404);
  });

  it("POST /admin/categories cleans up orphan category when translations insert fails", async () => {
    const deletedIds: string[] = [];
    mocks.mockAdmin = {
      from: (table: string) => {
        if (table === "categories") {
          return {
            insert: () => ({
              select: () => ({
                single: async () => ({ data: { id: "orphan-cat-1" }, error: null }),
              }),
            }),
            delete: () => ({
              eq: async (_col: string, id: string) => {
                deletedIds.push(id);
                return { error: null };
              },
            }),
          };
        }
        if (table === "category_translations") {
          return {
            insert: async () => ({ error: { code: "23505", message: "duplicate lang_code" } }),
          };
        }
        throw new Error(`Unexpected table: ${table}`);
      },
    };

    const res = await invokeRoute(categoriesRouter, {
      method: "POST",
      path: "/admin/categories",
      body: { slug: "phones", translations: [{ lang_code: "az", title: "Telefon" }] },
    });

    expect(res.status).toBe(409);
    expect(deletedIds).toEqual(["orphan-cat-1"]);
  });

  it("DELETE /admin/categories/:id returns 409 on FK restriction and 404 when missing", async () => {
    mocks.mockAdmin = {
      from: () => ({
        delete: () => ({
          eq: () => ({
            select: async () => ({ data: null, error: { code: "23503", message: "FK violation" } }),
          }),
        }),
      }),
    };

    const conflictRes = await invokeRoute(categoriesRouter, {
      method: "DELETE",
      path: "/admin/categories/:id",
      params: { id: "cat-in-use" },
    });
    expect(conflictRes.status).toBe(409);

    mocks.mockAdmin = {
      from: () => ({
        delete: () => ({
          eq: () => ({
            select: async () => ({ data: [], error: null }),
          }),
        }),
      }),
    };

    const notFoundRes = await invokeRoute(categoriesRouter, {
      method: "DELETE",
      path: "/admin/categories/:id",
      params: { id: "cat-missing" },
    });
    expect(notFoundRes.status).toBe(404);
  });

  it("DELETE /admin/bundles/:id returns 404 when bundle does not exist and writes no audit row", async () => {
    mocks.mockAdmin = {
      from: () => ({
        update: () => ({
          eq: () => ({
            select: async () => ({ data: [], error: null }),
          }),
        }),
      }),
    };

    const res = await invokeRoute(bundlesRouter, {
      method: "DELETE",
      path: "/admin/bundles/:id",
      params: { id: "bundle-missing" },
    });

    expect(res.status).toBe(404);
    expect(mocks.writeAuditSpy).not.toHaveBeenCalled();
  });

  it("PUT /admin/bundles/:id rejects unknown variant_id before deleting existing bundle_lines", async () => {
    const deletedTables: string[] = [];
    mocks.mockAdmin = {
      from: (table: string) => {
        if (table === "product_variants") {
          return {
            select: () => ({
              in: async () => ({ data: [], error: null }),
            }),
          };
        }
        return {
          delete: () => {
            deletedTables.push(table);
            return { eq: async () => ({ error: null }) };
          },
        };
      },
    };

    const res = await invokeRoute(bundlesRouter, {
      method: "PUT",
      path: "/admin/bundles/:id",
      params: { id: "11111111-1111-4111-8111-111111111111" },
      body: {
        name: "Combo",
        bundle_price: 25,
        is_active: true,
        lines: [{ variant_id: "22222222-2222-4222-8222-222222222222", quantity: 1 }],
      },
    });

    expect(res.status).toBe(400);
    expect(deletedTables).toEqual([]);
    expect(mocks.writeAuditSpy).not.toHaveBeenCalled();
  });
});
