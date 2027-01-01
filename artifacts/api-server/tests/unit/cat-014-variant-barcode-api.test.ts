import { describe, it, expect, vi, beforeEach } from "vitest";
import { scopeStoreFilter } from "./helpers/store-scope-mock";

const mocks = vi.hoisted(() => ({
  mockAdmin: null as unknown,
}));

vi.mock("../../src/lib/supabase", async () => {
  // #538: requireTeam reads the role and keys with one get_team_access call (helpers/team-mock).
  const { teamAccess } = await import("./helpers/team-mock");
  return {
  getSupabase: () => ({ auth: { getUser: async () => ({ data: { user: { id: "admin-1" } }, error: null }) } }),
  getAdminSupabase: () => ({
    rpc: (fn: string, args?: unknown) => (fn === "get_team_access" ? { maybeSingle: async () => teamAccess("admin") } : (mocks.mockAdmin as { rpc?: (f: string, a: unknown) => unknown }).rpc?.(fn, args)),
    from: (table: string) => {
      if (table === "users") {
        const q: Record<string, unknown> = { single: async () => ({ data: { role: "admin" }, error: null }), maybeSingle: async () => ({ data: { role: "admin" }, error: null }) };
        q.eq = () => q;
        return { select: () => ({ eq: () => q }) };
      }
      return scopeStoreFilter((mocks.mockAdmin as { from: (t: string) => unknown }).from(table));
    },
  }),
};
});
vi.mock("../../src/lib/audit", () => ({ writeAudit: vi.fn() }));

import inventoryRouter from "../../src/routes/inventory";

async function invokePatchVariant(id: string, body: unknown) {
  const stack = (inventoryRouter as unknown as { stack: Array<{ route?: { path: string; methods: Record<string, boolean>; stack: Array<{ handle: (req: unknown, res: unknown, next: () => void) => unknown }> } }> }).stack;
  const layer = stack.find((l) => l.route?.path === "/admin/variants/:id" && l.route.methods.patch);
  if (!layer?.route) throw new Error("PATCH /admin/variants/:id missing");
  let status = 200;
  let respBody: unknown;
  let sent = false;
  const req = { method: "PATCH", params: { id }, query: {}, body, headers: { authorization: "Bearer tok" }, store: { id: "00000000-0000-4000-8000-000000000001" }, log: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } };
  const res = { status(c: number) { status = c; return this; }, json(b: unknown) { respBody = b; sent = true; return this; } };
  for (const h of layer.route.stack) {
    if (sent) break;
    let next = false;
    await h.handle(req, res, () => { next = true; });
    if (!next && !sent) break;
  }
  return { status, body: respBody };
}

beforeEach(() => vi.clearAllMocks());

describe("CAT-014 API: PATCH /admin/variants/:id barcode handling", () => {
  // #785: the demote/upsert/delete now run inside admin_update_variant (proved in
  // supabase/tests/variant_write_sync.test.sql); the route must send the barcode, and null to clear it.
  it("demotes old primary barcode when replaced and deletes when cleared", async () => {
    const patches: Array<Record<string, unknown>> = [];
    mocks.mockAdmin = {
      rpc: async (fn: string, args: { p_patch: Record<string, unknown> }) => {
        if (fn === "admin_update_variant") patches.push(args.p_patch);
        return { data: null, error: null };
      },
      from: (t: string) => {
        if (t === "product_variants") return { update: () => { throw new Error("no direct variant write"); } };
        if (t === "variant_barcodes") {
          return { select: () => ({ eq: () => ({ neq: () => ({ limit: () => ({ maybeSingle: async () => ({ data: null, error: null }) }) }) }) }) };
        }
        throw new Error(`Unexpected ${t}`);
      },
    };
    const r1 = await invokePatchVariant("v-1", { price: 20, barcode: "9999" });
    expect(r1.status).toBe(200);
    expect(patches[0]).toMatchObject({ price: 20, barcode: "9999", barcode_source: "manufacturer" });

    const r2 = await invokePatchVariant("v-1", { price: 20, barcode: "" });
    expect(r2.status).toBe(200);
    expect(patches[1]).toMatchObject({ price: 20, barcode: null });
  });
});
