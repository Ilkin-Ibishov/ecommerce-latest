import { describe, it, expect, vi, beforeEach } from "vitest";
import bundlesRouter from "../../src/routes/admin/bundles";

const mocks = vi.hoisted(() => ({
  mockAdmin: null as unknown,
  writeAuditSpy: vi.fn(),
}));

// #538: the routes moved to requireTeam + guard(); requireTeam runs this file's requireStaffOrAdmin mock (helpers/team-mock).
vi.mock("../../src/middlewares/requireTeam", async (importOriginal) => (await import("./helpers/team-mock"))
  .teamMock(await importOriginal(), (await import("../../src/middlewares/requireStaffOrAdmin")).requireStaffOrAdmin));
vi.mock("../../src/middlewares/requireStaffOrAdmin", () => ({
  requireStaffOrAdmin: (req: Record<string, unknown>, _res: unknown, next: () => void) => {
    req.admin = mocks.mockAdmin;
    req.user = { id: "admin-1" };
    req.userRole = "admin";
    next();
  },
  ownerOnly: (_req: unknown, _res: unknown, next: () => void) => next(),
}));
vi.mock("../../src/lib/audit", () => ({ writeAudit: mocks.writeAuditSpy }));

interface RouteLayer {
  route?: { path: string; methods: Record<string, boolean>; stack: Array<{ handle: (req: unknown, res: unknown, next: (err?: unknown) => void) => unknown }> };
}

async function invoke(method: string, path: string, opts: { params?: Record<string, string>; body?: unknown } = {}) {
  const stack = (bundlesRouter as unknown as { stack?: RouteLayer[] }).stack ?? [];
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

describe("API-006 / API-007 (CAT): bundles write error checks and pre-validation", () => {
  it("DELETE /admin/bundles/:id returns 404 when missing and writes no audit row", async () => {
    mocks.mockAdmin = {
      from: () => ({ update: () => ({ eq: () => ({ select: async () => ({ data: [], error: null }) }) }) }),
    };
    const res = await invoke("DELETE", "/admin/bundles/:id", { params: { id: "bundle-missing" } });
    expect(res.status).toBe(404);
    expect(mocks.writeAuditSpy).not.toHaveBeenCalled();
  });

  it("PUT /admin/bundles/:id rejects unknown variant_id before deleting existing bundle_lines", async () => {
    const deletedTables: string[] = [];
    mocks.mockAdmin = {
      from: (table: string) => {
        if (table === "product_variants") return { select: () => ({ in: async () => ({ data: [], error: null }) }) };
        return { delete: () => { deletedTables.push(table); return { eq: async () => ({ error: null }) }; } };
      },
    };
    const res = await invoke("PUT", "/admin/bundles/:id", {
      params: { id: "11111111-1111-4111-8111-111111111111" },
      body: { name: "Combo", bundle_price: 25, is_active: true, lines: [{ variant_id: "22222222-2222-4222-8222-222222222222", quantity: 1 }] },
    });
    expect(res.status).toBe(400);
    expect(deletedTables).toEqual([]);
    expect(mocks.writeAuditSpy).not.toHaveBeenCalled();
  });

  it("PUT /admin/bundles/:id rejects duplicate variant_id with 400 before updating bundle or deleting lines", async () => {
    const touched: string[] = [];
    mocks.mockAdmin = {
      from: (table: string) => {
        touched.push(table);
        throw new Error(`Must not touch ${table} on duplicate variant_id`);
      },
    };
    const vId = "22222222-2222-4222-8222-222222222222";
    const res = await invoke("PUT", "/admin/bundles/:id", {
      params: { id: "11111111-1111-4111-8111-111111111111" },
      body: {
        name: "Combo",
        bundle_price: 25,
        is_active: true,
        lines: [
          { variant_id: vId, quantity: 1 },
          { variant_id: vId, quantity: 2 },
        ],
      },
    });
    expect(res.status).toBe(400);
    expect(touched).toEqual([]);
    expect(mocks.writeAuditSpy).not.toHaveBeenCalled();
  });
});
