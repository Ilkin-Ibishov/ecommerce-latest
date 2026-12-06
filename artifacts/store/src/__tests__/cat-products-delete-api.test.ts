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

async function invokeDelete(path: string, opts: { params?: Record<string, string>; body?: unknown }) {
  const stack = (productsRouter as unknown as { stack?: RouteLayer[] }).stack ?? [];
  const layer = stack.find((l) => l.route?.path === path && l.route.methods.delete);
  if (!layer?.route) throw new Error(`DELETE ${path} not found`);
  let status = 200;
  let body: unknown;
  let sent = false;
  const req = { method: "DELETE", params: opts.params ?? {}, query: {}, body: opts.body ?? {}, headers: {}, log: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } };
  const res = {
    status(c: number) { status = c; return this; },
    json(p: unknown) { body = p; sent = true; return this; },
  };
  for (const h of layer.route.stack) {
    if (sent) break;
    let nextCalled = false;
    await h.handle(req, res, () => { nextCalled = true; });
    if (!nextCalled && !sent) break;
  }
  return { status, body };
}

beforeEach(() => vi.clearAllMocks());

describe("CAT-005 API: product delete checks FK errors, 404, per-id bulk reporting, and audit", () => {
  it("DELETE /admin/products/:id returns 409 and writes no audit row when FK 23503 blocks delete", async () => {
    mocks.mockAdmin = {
      from: (table: string) => {
        if (table === "products") {
          return {
            delete: () => ({
              eq: () => ({
                select: async () => ({ data: null, error: { code: "23503", message: "violates FK stock_movements_variant_id_fkey" } }),
              }),
            }),
          };
        }
        throw new Error(`Unexpected table: ${table}`);
      },
    };
    const res = await invokeDelete("/admin/products/:id", { params: { id: "p-history" } });
    expect(res.status).toBe(409);
    expect((res.body as { error: string }).error).toMatch(/stock or sales history/i);
    expect(mocks.writeAuditSpy).not.toHaveBeenCalled();
  });

  it("DELETE /admin/products/:id returns 404 when row does not exist and writes no audit row", async () => {
    mocks.mockAdmin = {
      from: () => ({ delete: () => ({ eq: () => ({ select: async () => ({ data: [], error: null }) }) }) }),
    };
    const res = await invokeDelete("/admin/products/:id", { params: { id: "p-missing" } });
    expect(res.status).toBe(404);
    expect(mocks.writeAuditSpy).not.toHaveBeenCalled();
  });

  it("DELETE /admin/products/bulk reports per-id deleted and failed (207) and audits only deleted", async () => {
    mocks.mockAdmin = {
      from: () => ({
        delete: () => ({
          eq: (_col: string, id: string) => ({
            select: async () =>
              id === "p-history"
                ? { data: null, error: { code: "23503", message: "FK violation" } }
                : { data: [{ id }], error: null },
          }),
        }),
      }),
    };
    const res = await invokeDelete("/admin/products/bulk", { body: { ids: ["p-ok", "p-history"] } });
    expect(res.status).toBe(207);
    const body = res.body as { deleted: string[]; failed: Array<{ id: string }>; count: number };
    expect(body.deleted).toEqual(["p-ok"]);
    expect(body.count).toBe(1);
    expect(body.failed.map((f) => f.id)).toEqual(["p-history"]);
    expect(mocks.writeAuditSpy).toHaveBeenCalledWith(
      expect.objectContaining({ action: "bulk_delete_products", details: expect.objectContaining({ ids: ["p-ok"], failed_count: 1 }) }),
    );
  });

  it("DELETE /admin/products/bulk returns 409 and skips audit when all deletes are blocked", async () => {
    mocks.mockAdmin = {
      from: () => ({ delete: () => ({ eq: () => ({ select: async () => ({ data: null, error: { code: "23503", message: "FK violation" } }) }) }) }),
    };
    const res = await invokeDelete("/admin/products/bulk", { body: { ids: ["p-1", "p-2"] } });
    expect(res.status).toBe(409);
    expect((res.body as { deleted: string[]; count: number }).deleted).toEqual([]);
    expect((res.body as { deleted: string[]; count: number }).count).toBe(0);
    expect(mocks.writeAuditSpy).not.toHaveBeenCalled();
  });
});
