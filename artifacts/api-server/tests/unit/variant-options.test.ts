import { describe, it, expect, vi, beforeEach } from "vitest";
import {
  checkVariantOptionRules,
  mapVariantOptions,
  normalizeOptionLabels,
  optionComboKey,
} from "../../src/lib/inventory/variant-options";
import { scopeStoreFilter } from "./helpers/store-scope-mock";
import inventoryRouter from "../../src/routes/inventory";

const mocks = vi.hoisted(() => ({
  role: "admin" as "admin" | "staff",
  permissions: undefined as string[] | undefined,
  userId: "user-1",
  mockAdmin: null as unknown,
  writeAuditSpy: vi.fn(),
}));

vi.mock("../../src/lib/supabase", async () => {
  const { teamAccess } = await import("./helpers/team-mock");
  return {
    getSupabase: () => ({ auth: { getUser: async () => ({ data: { user: { id: mocks.userId } } }) } }),
    getAdminSupabase: () => ({
      rpc: (fn: string) => (fn === "get_team_access" ? { maybeSingle: async () => teamAccess(mocks.role, mocks.permissions as never) } : undefined),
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

async function invoke(method: "post" | "delete", path: string, params: Record<string, string>, body?: unknown) {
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

describe("variant option pure helpers (#754)", () => {
  it("normalizes option labels case-insensitively and preserves order", () => {
    expect(normalizeOptionLabels([" 30 sm ", "50 sm", "30 SM", "", "100 sm"])).toEqual(["30 sm", "50 sm", "100 sm"]);
  });

  it("builds order-insensitive collision-free combo keys", () => {
    expect(optionComboKey(["b", "a", "a"])).toBe(optionComboKey(["a", "b"]));
    expect(optionComboKey(["a|b", "c"])).not.toBe(optionComboKey(["a", "b|c"]));
  });

  it("rejects duplicate option types on one variant", () => {
    const res = checkVariantOptionRules(
      [{ id: "v1", option_type_id: "t-size" }, { id: "v2", option_type_id: "t-size" }],
      [],
    );
    expect(res).toMatchObject({ ok: false, status: 400, code: "duplicate_option_type" });
  });

  it("rejects duplicate option combinations among sibling variants, ignoring self on edit", () => {
    const siblings = [{ variant_id: "var-1", option_value_ids: ["v-s", "v-brown"] }];
    expect(checkVariantOptionRules([{ id: "v-brown", option_type_id: "t-color" }, { id: "v-s", option_type_id: "t-size" }], siblings))
      .toMatchObject({ ok: false, status: 409, code: "variant_option_combo_exists" });
    expect(checkVariantOptionRules([{ id: "v-brown", option_type_id: "t-color" }, { id: "v-s", option_type_id: "t-size" }], siblings, "var-1"))
      .toMatchObject({ ok: true });
  });

  it("maps and sorts variant options with option type names", () => {
    const types = new Map([
      ["t-size", { name: "Ölçü", sort_order: 1 }],
      ["t-color", { name: "Rəng", sort_order: 0 }],
    ]);
    const mapped = mapVariantOptions([
      { option_value_id: "v-50", product_option_values: { id: "v-50", value: "50 sm", option_type_id: "t-size" } },
      { option_value_id: "v-brn", product_option_values: { id: "v-brn", value: "Qəhvəyi", option_type_id: "t-color" } },
    ], types);
    expect(mapped).toEqual([
      { option_type_id: "t-color", option_type_name: "Rəng", option_value_id: "v-brn", value: "Qəhvəyi" },
      { option_type_id: "t-size", option_type_name: "Ölçü", option_value_id: "v-50", value: "50 sm" },
    ]);
  });
});

describe("inventory-options routes RBAC & conflict guards (#754)", () => {
  it("refuses staff without products.manage on option creation (403)", async () => {
    mocks.role = "staff";
    mocks.mockAdmin = { from: (t: string) => { throw new Error(`Unexpected touch on ${t}`); } };
    const res = await invoke("post", "/admin/products/:id/options", { id: "prod-1" }, { name: "Ölçü", values: ["30 sm"] });
    expect(res.status).toBe(403);
  });

  it("creates an option type with deduplicated initial values (201)", async () => {
    const insertedValues: unknown[] = [];
    mocks.mockAdmin = {
      from: (table: string) => {
        if (table === "products") return { select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { id: "prod-1" }, error: null }) }) }) };
        if (table === "product_option_types") {
          return {
            select: () => ({ eq: () => ({ order: () => ({ limit: async () => ({ data: [], error: null }) }) }) }),
            insert: () => ({ select: () => ({ single: async () => ({ data: { id: "ot-1", name: "Ölçü", sort_order: 0 }, error: null }) }) }),
          };
        }
        if (table === "product_option_values") {
          return {
            insert: (rows: unknown[]) => {
              insertedValues.push(...rows);
              return { select: async () => ({ data: (rows as Array<{ value: string; sort_order: number }>).map((r, i) => ({ id: `ov-${i}`, ...r })), error: null }) };
            },
          };
        }
        throw new Error(`Unexpected table: ${table}`);
      },
    };
    const res = await invoke("post", "/admin/products/:id/options", { id: "prod-1" }, { name: "Ölçü", values: ["30 sm", "50 sm", "30 SM"] });
    expect(res.status).toBe(201);
    expect(insertedValues).toHaveLength(2);
    expect(res.body).toMatchObject({ id: "ot-1", name: "Ölçü", values: [{ id: "ov-0", value: "30 sm" }, { id: "ov-1", value: "50 sm" }] });
  });

  it("refuses deleting an option value currently attached to a variant (409)", async () => {
    mocks.mockAdmin = {
      from: (table: string) => {
        if (table === "product_option_values") return { select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { id: "ov-1", value: "30 sm", option_type_id: "ot-1" }, error: null }) }) }) };
        if (table === "variant_option_values") return { select: () => ({ eq: () => ({ limit: async () => ({ data: [{ variant_id: "var-1" }], error: null }) }) }) };
        throw new Error(`Unexpected table: ${table}`);
      },
    };
    const res = await invoke("delete", "/admin/option-values/:valueId", { valueId: "ov-1" });
    expect(res.status).toBe(409);
    expect(res.body).toMatchObject({ code: "option_value_in_use" });
  });
});
