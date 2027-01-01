import { describe, it, expect, vi, beforeEach } from "vitest";
import { scopeStoreFilter } from "./helpers/store-scope-mock";
import inventoryRouter from "../../src/routes/inventory";

const mocks = vi.hoisted(() => ({
  role: "admin" as "admin" | "staff",
  permissions: undefined as string[] | undefined,
  mockAdmin: null as unknown,
  writeAuditSpy: vi.fn(),
}));

vi.mock("../../src/lib/supabase", async () => {
  const { teamAccess } = await import("./helpers/team-mock");
  return {
    getSupabase: () => ({ auth: { getUser: async () => ({ data: { user: { id: "user-1" } } }) } }),
    getAdminSupabase: () => ({
      rpc: (fn: string, args?: unknown) => (fn === "get_team_access" ? { maybeSingle: async () => teamAccess(mocks.role, mocks.permissions as never) } : (mocks.mockAdmin as { rpc?: (f: string, a: unknown) => unknown }).rpc?.(fn, args)),
      from: (table: string) => {
        if (table === "users") {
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

async function invoke(method: "get" | "patch", path: string, params: Record<string, string>, body?: unknown) {
  const stack = (inventoryRouter as unknown as { stack?: RouteLayer[] }).stack ?? [];
  const layer = stack.find((l) => l.route?.path === path && l.route.methods[method]);
  if (!layer?.route) throw new Error(`${method.toUpperCase()} ${path} not found`);
  let status = 200;
  let respBody: unknown;
  let sent = false;
  const req = { method: method.toUpperCase(), params, query: {}, body, headers: { authorization: "Bearer test-token" }, store: { id: "00000000-0000-4000-8000-000000000001" }, log: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } };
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
  mocks.role = "admin";
  mocks.permissions = undefined;
});

describe("variant options PATCH & GET (#754 audit)", () => {
  it("validates option_value_ids BEFORE updating product_variants (C-2 atomicity)", async () => {
    const updated = vi.fn();
    mocks.mockAdmin = {
      from: (table: string) => {
        if (table === "product_variants") {
          return {
            select: () => ({
              eq: () => ({
                maybeSingle: async () => ({ data: { id: "var-1", product_id: "prod-1", variant_option_values: [] }, error: null }),
              }),
            }),
            update: () => { updated(); return { eq: () => ({ select: async () => ({ data: [{ id: "var-1" }], error: null }) }) }; },
          };
        }
        if (table === "product_option_values") {
          return {
            select: () => ({
              in: async () => ({
                data: [{ id: "11111111-1111-1111-1111-111111111111", option_type_id: "ot-other", product_option_types: { id: "ot-other", product_id: "prod-OTHER" } }],
                error: null,
              }),
            }),
          };
        }
        throw new Error(`Unexpected table: ${table}`);
      },
    };

    const res = await invoke("patch", "/admin/variants/:id", { id: "var-1" }, {
      price: 99,
      option_value_ids: ["11111111-1111-1111-1111-111111111111"],
    });
    expect(res.status).toBe(400);
    expect(res.body).toMatchObject({ code: "option_wrong_product" });
    expect(updated).not.toHaveBeenCalled();
    expect(mocks.writeAuditSpy).not.toHaveBeenCalled();
  });

  it("audits option_value_ids changes via diff (H-3)", async () => {
    const oldId = "11111111-1111-1111-1111-111111111111";
    const newId = "22222222-2222-2222-2222-222222222222";
    const sent: unknown[] = [];
    mocks.mockAdmin = {
      // #785: the option value diff is applied inside admin_update_variant (supabase/tests/variant_write_sync.test.sql).
      rpc: async (fn: string, args: { p_patch: { option_value_ids?: unknown } }) => {
        if (fn === "admin_update_variant") sent.push(args.p_patch.option_value_ids);
        return { data: null, error: null };
      },
      from: (table: string) => {
        if (table === "product_variants") {
          return {
            select: () => ({
              eq: () => {
                const res = async () => ({ data: [{ id: "var-1", variant_option_values: [{ option_value_id: oldId }] }], error: null });
                return Object.assign(res(), {
                  maybeSingle: async () => ({ data: { id: "var-1", product_id: "prod-1", variant_option_values: [{ option_value_id: oldId }] }, error: null }),
                });
              },
            }),
          };
        }
        if (table === "product_option_values") {
          return { select: () => ({ in: async () => ({ data: [{ id: newId, option_type_id: "ot-1", product_option_types: { id: "ot-1", product_id: "prod-1" } }], error: null }) }) };
        }
        throw new Error(`Unexpected table: ${table}`);
      },
    };

    const res = await invoke("patch", "/admin/variants/:id", { id: "var-1" }, { option_value_ids: [newId] });
    expect(res.status).toBe(200);
    expect(sent).toEqual([[newId]]);
    expect(mocks.writeAuditSpy).toHaveBeenCalledWith(expect.objectContaining({
      action: "update_variant",
      details: expect.objectContaining({ changes: { option_value_ids: [[oldId], [newId]] } }),
    }));
  });

  it("GET /admin/products/:id/variants preserves null cost_price and returns cost_is_free + option_types (H-2)", async () => {
    mocks.mockAdmin = {
      from: (table: string) => {
        if (table === "product_variants") {
          return {
            select: () => ({
              eq: () => ({
                order: async () => ({
                  data: [{
                    id: "var-1", sku: "TB-30", price: 25, on_hand: 2, unit_of_measure: "pcs",
                    variant_barcodes: [], variant_costs: [],
                    variant_option_values: [{ option_value_id: "ov-1", product_option_values: { id: "ov-1", value: "30 sm", option_type_id: "ot-1" } }],
                  }],
                  error: null,
                }),
              }),
            }),
          };
        }
        if (table === "product_option_types") {
          return {
            select: () => ({
              eq: () => ({
                order: () => ({
                  order: async () => ({
                    data: [{ id: "ot-1", name: "Ölçü", sort_order: 0, product_option_values: [{ id: "ov-1", value: "30 sm", sort_order: 0 }] }],
                    error: null,
                  }),
                }),
              }),
            }),
          };
        }
        throw new Error(`Unexpected table: ${table}`);
      },
    };
    const res = await invoke("get", "/admin/products/:id/variants", { id: "prod-1" });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      option_types: [{ id: "ot-1", name: "Ölçü", values: [{ id: "ov-1", value: "30 sm" }] }],
      variants: [{ id: "var-1", cost_price: null, cost_is_free: false, options: [{ option_type_name: "Ölçü", value: "30 sm" }] }],
    });
  });
});
