import { describe, it, expect, vi, beforeEach } from "vitest";
import productsRouter from "../../src/routes/admin/products";

const mocks = vi.hoisted(() => ({
  mockAdmin: null as unknown,
  mockUser: { id: "admin-1" },
  writeAuditSpy: vi.fn(),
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
vi.mock("../../src/lib/rpc", () => ({ setProductStockSafe: vi.fn() }));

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
  it("POST /admin/products delegates write atomically to admin_save_product and skips audit on error", async () => {
    const rpcCalls: Array<{ fn: string; params: Record<string, unknown> }> = [];
    mocks.mockAdmin = {
      rpc: async (fn: string, params: Record<string, unknown>) => {
        rpcCalls.push({ fn, params });
        return { data: null, error: { code: "23505", message: "dup sku" } };
      },
      from: (t: string) => {
        throw new Error(`Unexpected non-atomic write on table: ${t}`);
      },
    };
    const res = await invoke("POST", "/admin/products", { body: { slug: "new-prod", price: 25, initial_quantity: 5 } });
    expect(res.status).toBe(409);
    expect(rpcCalls).toHaveLength(1);
    expect(rpcCalls[0]?.fn).toBe("admin_save_product");
    expect(rpcCalls[0]?.params.p_product_id).toBeNull();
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

  it("POST /admin/products/:id/duplicate calls atomic admin_duplicate_product RPC cleanly", async () => {
    mocks.mockAdmin = {
      rpc: async () => ({ data: null, error: { code: "23505", message: "dup" } }),
      from: (t: string) => {
        throw new Error(`Unexpected non-atomic table access: ${t}`);
      },
    };
    const failRes = await invoke("POST", "/admin/products/:id/duplicate", { params: { id: "src-1" } });
    expect(failRes.status).toBe(409);
    expect(mocks.writeAuditSpy).not.toHaveBeenCalled();

    mocks.mockAdmin = {
      rpc: async () => ({ data: "dup-2", error: null }),
    };
    const okRes = await invoke("POST", "/admin/products/:id/duplicate", { params: { id: "src-1" } });
    expect(okRes.status).toBe(201);
    expect(okRes.body).toEqual({ id: "dup-2" });
    expect(mocks.writeAuditSpy).toHaveBeenCalledWith(expect.objectContaining({ action: "duplicate_product", entityId: "dup-2" }));
  });
});
