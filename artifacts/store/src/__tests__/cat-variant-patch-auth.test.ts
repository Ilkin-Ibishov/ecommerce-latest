import { describe, it, expect, vi, beforeEach } from "vitest";
import { scopeStoreFilter } from "./helpers/store-scope-mock";
import inventoryRouter from "../../../api-server/src/routes/inventory";

const mocks = vi.hoisted(() => ({
  role: "staff" as "admin" | "staff",
  userId: "user-1",
  mockAdmin: null as unknown,
  writeAuditSpy: vi.fn(),
}));

vi.mock("../../../api-server/src/lib/supabase", () => ({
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
  }),
}));
vi.mock("../../../api-server/src/lib/audit", () => ({ writeAudit: mocks.writeAuditSpy }));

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
  const req = { method: "PATCH", params, query: {}, body, headers: { authorization: "Bearer test-token" }, log: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } };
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
      from: (table: string) => {
        if (table === "product_variants") {
          return { update: (p: unknown) => { updates.push(p); return { eq: () => ({ select: async () => ({ data: [{ id: "var-1" }], error: null }) }) }; } };
        }
        throw new Error(`Unexpected table: ${table}`);
      },
    };
    const adminRes = await invokePatchVariant({ id: "var-1" }, { price: 25 });
    expect(adminRes.status).toBe(200);
    expect(updates).toEqual([{ price: 25 }]);
    expect(mocks.writeAuditSpy).toHaveBeenCalledWith(expect.objectContaining({ action: "update_variant", entityId: "var-1" }));
  });

  it("returns 404 when variant is missing even with empty updates (e.g. { cost_price: 10 }) without writing variant_costs or audit", async () => {
    mocks.role = "admin";
    mocks.mockAdmin = {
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
