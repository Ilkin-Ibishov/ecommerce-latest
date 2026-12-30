import { describe, it, expect, vi, beforeEach } from "vitest";
import { scopeStoreFilter } from "./helpers/store-scope-mock";
import inventoryRouter from "../../src/routes/inventory";

const mocks = vi.hoisted(() => ({
  role: "staff" as "admin" | "staff",
  // #538: an employee's keys (undefined: the template of the role, helpers/team-mock).
  permissions: undefined as string[] | undefined,
  userId: "user-1",
  mockAdmin: null as unknown,
  writeAuditSpy: vi.fn(),
}));

vi.mock("../../src/lib/supabase", async () => {
  // #538: requireTeam reads the role and keys with one get_team_access call (helpers/team-mock).
  const { teamAccess } = await import("./helpers/team-mock");
  return {
  getSupabase: () => ({ auth: { getUser: async () => ({ data: { user: { id: mocks.userId } } }) } }),
  getAdminSupabase: () => ({
    rpc: (fn: string, args?: unknown) => (fn === "get_team_access" ? { maybeSingle: async () => teamAccess(mocks.role, mocks.permissions as never) } : (mocks.mockAdmin as { rpc?: (f: string, a: unknown) => unknown }).rpc?.(fn, args)),
    from: (table: string) => {
      if (table === "users") {
        // chainable: the store scope adds .eq("store_id", ...)
        const q: Record<string, unknown> = { single: async () => ({ data: { role: mocks.role }, error: null }), maybeSingle: async () => ({ data: { role: mocks.role }, error: null }) };
        q.eq = () => q;
        return { select: () => ({ eq: () => q }) };
      }
      return scopeStoreFilter((mocks.mockAdmin as { from: (t: string) => unknown }).from(table));
    },
  }),
};
});
vi.mock("../../src/lib/audit", () => ({ writeAudit: mocks.writeAuditSpy }));

interface RouteLayer {
  route?: { path: string; methods: Record<string, boolean>; stack: Array<{ handle: (req: unknown, res: unknown, next: (err?: unknown) => void) => unknown }> };
}

async function invokePatchVariant(params: Record<string, string>, body: unknown) {
  const stack = (inventoryRouter as unknown as { stack?: RouteLayer[] }).stack ?? [];
  const layer = stack.find((l) => l.route?.path === "/admin/variants/:id" && l.route.methods.patch);
  if (!layer?.route) throw new Error("PATCH /admin/variants/:id not found");
  let status = 200;
  let respBody: unknown;
  let sent = false;
  const req = { method: "PATCH", params, query: {}, body, headers: { authorization: "Bearer test-token" }, store: { id: "00000000-0000-4000-8000-000000000001" }, log: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } };
  const res = { status(c: number) { status = c; return this; }, json(p: unknown) { respBody = p; sent = true; return this; } };
  for (const h of layer.route.stack) {
    if (sent) break;
    let nextCalled = false;
    await h.handle(req, res, () => { nextCalled = true; });
    if (!nextCalled && !sent) break;
  }
  return { status, body: respBody };
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.permissions = undefined;
});

describe("CAT-008 API: PATCH /admin/variants/:id role guards and 404 check", () => {
  it("staff token cannot change is_default (403)", async () => {
    mocks.role = "staff";
    mocks.mockAdmin = { from: (t: string) => { throw new Error(`Unexpected DB write on ${t}`); } };
    const res = await invokePatchVariant({ id: "var-1" }, { is_default: true });
    expect(res.status).toBe(403);
    expect(mocks.writeAuditSpy).not.toHaveBeenCalled();
  });

  it("staff token cannot change price (403), while admin can (200)", async () => {
    mocks.role = "staff";
    mocks.mockAdmin = { from: (t: string) => { throw new Error(`Unexpected DB write on ${t}`); } };
    const staffRes = await invokePatchVariant({ id: "var-1" }, { price: 12 });
    expect(staffRes.status).toBe(403);
    expect(mocks.writeAuditSpy).not.toHaveBeenCalled();

    mocks.role = "admin";
    const updates: unknown[] = [];
    mocks.mockAdmin = {
      // #785: the edit is one admin_update_variant call; the test reads the patch it sends.
      rpc: async (fn: string, args: { p_patch: unknown }) => { if (fn === "admin_update_variant") updates.push(args.p_patch); return { data: null, error: null }; },
      from: (table: string) => { throw new Error(`Unexpected table: ${table}`); },
    };
    const adminRes = await invokePatchVariant({ id: "var-1" }, { price: 25 });
    expect(adminRes.status).toBe(200);
    expect(updates).toEqual([{ price: 25 }]);
    expect(mocks.writeAuditSpy).toHaveBeenCalledWith(expect.objectContaining({ action: "update_variant", entityId: "var-1" }));
  });

  it("returns 404 when variant is missing even with empty updates (e.g. { cost_price: 10 }) without writing variant_costs or audit", async () => {
    mocks.role = "admin";
    mocks.mockAdmin = {
      // #785: admin_update_variant raises ST002 for a missing variant before any write.
      rpc: async () => ({ data: null, error: { code: "ST002", message: "Variant var-missing not found" } }),
      from: (table: string) => {
        if (table === "product_variants") {
          return { select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: null, error: null }) }) }) };
        }
        throw new Error(`Must not touch ${table} when variant is missing`);
      },
    };
    const res = await invokePatchVariant({ id: "var-missing" }, { cost_price: 10 });
    expect(res.status).toBe(404);
    expect(mocks.writeAuditSpy).not.toHaveBeenCalled();
  });
});

describe("#538 §4.3: the variant edit by permission", () => {
  const writes = () => {
    const updates: unknown[] = [];
    mocks.mockAdmin = {
      rpc: async (fn: string, args: { p_patch: unknown }) => { if (fn === "admin_update_variant") updates.push(args.p_patch); return { data: null, error: null }; },
      from: (table: string) => { throw new Error(`Unexpected table: ${table}`); },
    };
    return updates;
  };

  it("products.manage changes the price; a cost correction also needs money.view", async () => {
    mocks.role = "staff";
    mocks.permissions = ["products.view", "products.manage"];
    const updates = writes();
    expect((await invokePatchVariant({ id: "var-1" }, { price: 30 })).status).toBe(200);
    expect(updates).toEqual([{ price: 30 }]);
    const cost = await invokePatchVariant({ id: "var-1" }, { cost_price: 10 });
    expect(cost.status).toBe(403);
    expect(cost.body).toEqual({ error: "missing_permission" });
  });

  it("stock.manage alone (a Seller) edits non-price fields but not the price", async () => {
    mocks.role = "staff";
    const updates = writes();
    expect((await invokePatchVariant({ id: "var-1" }, { sku: "SKU-1" })).status).toBe(200);
    expect(updates).toEqual([{ sku: "SKU-1" }]);
    expect((await invokePatchVariant({ id: "var-1" }, { price: 30 })).body).toEqual({ error: "missing_permission" });
  });
});
