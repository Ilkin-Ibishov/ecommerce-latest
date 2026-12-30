import { describe, it, expect, vi, beforeEach } from "vitest";
import { scopeStoreFilter } from "./helpers/store-scope-mock";
import inventoryRouter from "../../src/routes/inventory";

const mocks = vi.hoisted(() => ({
  role: "staff" as "admin" | "staff",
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
    from: (table: string) => {
      if (table === "users") {
        // chainable: the store scope adds .eq("store_id", ...)
        const q: Record<string, unknown> = { single: async () => ({ data: { role: mocks.role }, error: null }), maybeSingle: async () => ({ data: { role: mocks.role }, error: null }) };
        q.eq = () => q;
        return { select: () => ({ eq: () => q }) };
      }
      return scopeStoreFilter((mocks.mockAdmin as { from: (t: string) => unknown }).from(table));
    },
    // S3: the opening cost goes through set_opening_cost, not a direct variant_costs insert.
    rpc: (fn: string) => (fn === "get_team_access" ? { maybeSingle: async () => teamAccess(mocks.role) } : (async () => (mocks.mockAdmin as { from: (t: string) => unknown }).from(`rpc:${fn}`))()),
  }),
};
});
vi.mock("../../src/lib/audit", () => ({ writeAudit: mocks.writeAuditSpy }));

interface RouteLayer {
  route?: { path: string; methods: Record<string, boolean>; stack: Array<{ handle: (req: unknown, res: unknown, next: (err?: unknown) => void) => unknown }> };
}

async function invokePostVariant(params: Record<string, string>, body: unknown) {
  const stack = (inventoryRouter as unknown as { stack?: RouteLayer[] }).stack ?? [];
  const layer = stack.find((l) => l.route?.path === "/admin/products/:id/variants" && l.route.methods.post);
  if (!layer?.route) throw new Error("POST /admin/products/:id/variants not found");
  let status = 200;
  let respBody: unknown;
  let sent = false;
  const req = { method: "POST", params, query: {}, body, headers: { authorization: "Bearer test-token" }, store: { id: "00000000-0000-4000-8000-000000000001" }, log: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } };
  const res = { status(c: number) { status = c; return this; }, json(p: unknown) { respBody = p; sent = true; return this; } };
  for (const h of layer.route.stack) {
    if (sent) break;
    let nextCalled = false;
    await h.handle(req, res, () => { nextCalled = true; });
    if (!nextCalled && !sent) break;
  }
  return { status, body: respBody };
}

beforeEach(() => vi.clearAllMocks());

describe("CAT-008 API: POST /admin/products/:id/variants role and atomicity guards", () => {
  it("staff token with initial_quantity: 5 returns 403 and inserts no stock_movements", async () => {
    mocks.role = "staff";
    const touched: string[] = [];
    mocks.mockAdmin = {
      from: (table: string) => {
        touched.push(table);
        throw new Error(`Staff variant creation must be blocked before touching ${table}`);
      },
    };
    const res = await invokePostVariant({ id: "prod-1" }, { sku: "S-1", price: 10, initial_quantity: 5 });
    expect(res.status).toBe(403);
    expect(touched).toEqual([]);
    expect(mocks.writeAuditSpy).not.toHaveBeenCalled();
  });

  it("staff token cannot create a priced variant (403), while admin token can (201)", async () => {
    mocks.role = "staff";
    mocks.mockAdmin = { from: (t: string) => { throw new Error(`Unexpected DB write by staff on ${t}`); } };
    const staffRes = await invokePostVariant({ id: "prod-1" }, { sku: "CHEAP", price: 1 });
    expect(staffRes.status).toBe(403);

    mocks.role = "admin";
    const inserted: string[] = [];
    mocks.mockAdmin = {
      from: (table: string) => {
        inserted.push(table);
        if (table === "product_variants") return { insert: () => ({ select: () => ({ single: async () => ({ data: { id: "var-new" }, error: null }) }) }) };
        if (table.startsWith("rpc:")) return { data: null, error: null };
        return { insert: async () => ({ error: null }) };
      },
    };
    const adminRes = await invokePostVariant({ id: "prod-1" }, { sku: "ADMIN-VAR", price: 99, initial_quantity: 5, cost_price: 40 });
    expect(adminRes.status).toBe(201);
    expect(adminRes.body).toEqual({ id: "var-new" });
    expect(inserted).toEqual(["product_variants", "rpc:set_opening_cost", "stock_movements"]);
    expect(mocks.writeAuditSpy).toHaveBeenCalledWith(expect.objectContaining({ action: "create_variant", entityId: "var-new" }));
  });

  it("admin cleans up orphan variant if stock_movements insert fails", async () => {
    mocks.role = "admin";
    const deletedIds: string[] = [];
    mocks.mockAdmin = {
      from: (table: string) => {
        if (table === "product_variants") {
          return {
            insert: () => ({ select: () => ({ single: async () => ({ data: { id: "var-orphan" }, error: null }) }) }),
            delete: () => ({ eq: async (_c: string, id: string) => { deletedIds.push(id); return { error: null }; } }),
          };
        }
        if (table === "rpc:set_opening_cost") return { data: null, error: null };
        if (table === "stock_movements") return { insert: async () => ({ error: { message: "movement failed" } }) };
        throw new Error(`Unexpected table: ${table}`);
      },
    };
    const res = await invokePostVariant({ id: "prod-1" }, { sku: "FAIL-MOVE", price: 15, initial_quantity: 3, cost_price: 6 });
    expect(res.status).toBe(500);
    expect(deletedIds).toEqual(["var-orphan"]);
    expect(mocks.writeAuditSpy).not.toHaveBeenCalled();
  });
});
