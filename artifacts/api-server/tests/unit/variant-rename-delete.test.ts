import { describe, it, expect, vi, beforeEach } from "vitest";

const mocks = vi.hoisted(() => ({
  mockAdmin: null as unknown,
  writes: [] as Array<Record<string, unknown>>,
}));

vi.mock("../../src/lib/audit", () => ({ writeAudit: (x: Record<string, unknown>) => mocks.writes.push(x) }));
vi.mock("../../src/middlewares/requireTeam", () => ({
  requireTeam: (_req: unknown, _res: unknown, next: () => void) => next(),
  guard: () => (_req: unknown, _res: unknown, next: () => void) => next(),
  can: () => true,
}));

import inventoryRouter from "../../src/routes/inventory";

type Layer = { route?: { path: string; methods: Record<string, boolean>; stack: Array<{ handle: (req: unknown, res: unknown, next: () => void) => unknown }> } };

async function invoke(method: "patch" | "delete", path: string, params: Record<string, string>, body: Record<string, unknown> = {}) {
  const stack = (inventoryRouter as unknown as { stack: Layer[] }).stack;
  const layer = stack.find((l) => l.route?.path === path && l.route.methods[method])!;
  let status = 200;
  let jsonBody: unknown = null;
  const req = {
    method: method.toUpperCase(), params, query: {}, body, headers: {},
    admin: mocks.mockAdmin, user: { id: "u-owner" },
    log: { error: vi.fn(), info: vi.fn(), warn: vi.fn() },
  };
  const res = {
    status(c: number) { status = c; return this; },
    json(b: unknown) { jsonBody = b; return this; },
  };
  for (const h of layer.route!.stack) await h.handle(req, res, () => {});
  return { status, body: jsonBody };
}

/** A query chain: awaiting it gives `list`, maybeSingle() gives `one`, update() records and gives `updateError`. */
function fakeDb(one: unknown, list: unknown[] = [], updateError: unknown = null) {
  const updates: unknown[] = [];
  const chain = {
    select: () => chain,
    eq: () => chain,
    maybeSingle: async () => ({ data: one, error: null }),
    then: (resolve: (v: unknown) => void) => resolve({ data: list, error: null }),
    update: (u: unknown) => { updates.push(u); return { eq: async () => ({ error: updateError }) }; },
  };
  return { updates, db: { from: () => chain } };
}

beforeEach(() => { mocks.writes = []; });

describe.each([
  {
    path: "/admin/options/:optionTypeId", params: { optionTypeId: "ot-1" }, key: "name",
    row: { id: "ot-1", name: "Size", product_id: "p-1" },
    siblings: [{ id: "ot-1", name: "Size" }, { id: "ot-2", name: "Color" }],
    required: "option_name_required", exists: "option_type_exists", action: "rename_product_option",
  },
  {
    path: "/admin/option-values/:valueId", params: { valueId: "ot-1" }, key: "value",
    row: { id: "ot-1", value: "Size", option_type_id: "ot-9" },
    siblings: [{ id: "ot-1", value: "Size" }, { id: "ot-2", value: "Color" }],
    required: "option_value_required", exists: "option_value_exists", action: "rename_product_option_value",
  },
])("PATCH $path (#785)", ({ path, params, key, row, siblings, required, exists, action }) => {
  const patch = (text: string) => invoke("patch", path, params as unknown as Record<string, string>, { [key]: text });

  it("refuses a blank label and a missing row", async () => {
    mocks.mockAdmin = fakeDb(row, siblings).db;
    expect(await patch("   ")).toMatchObject({ status: 400, body: { code: required } });
    mocks.mockAdmin = fakeDb(null).db;
    expect(await patch("Weight")).toMatchObject({ status: 404 });
    expect(mocks.writes).toHaveLength(0);
  });

  it("refuses a sibling's label, checked case-insensitively and on a 23505 race", async () => {
    const taken = fakeDb(row, siblings);
    mocks.mockAdmin = taken.db;
    expect(await patch(" COLOR ")).toMatchObject({ status: 409, body: { code: exists } });
    expect(taken.updates).toHaveLength(0);
    mocks.mockAdmin = fakeDb(row, siblings, { code: "23505" }).db;
    expect(await patch("Weight")).toMatchObject({ status: 409, body: { code: exists } });
    expect(mocks.writes).toHaveLength(0);
  });

  it("renames, also to its own label in another case, and audits old and new", async () => {
    const ok = fakeDb(row, siblings);
    mocks.mockAdmin = ok.db;
    expect(await patch(" SIZE ")).toEqual({ status: 200, body: { success: true } });
    expect(ok.updates).toEqual([{ [key]: "SIZE" }]);
    expect(mocks.writes).toEqual([expect.objectContaining({ action, details: expect.objectContaining({ old: "Size", new: "SIZE" }) })]);
  });
});

describe("DELETE /admin/variants/:id (#785)", () => {
  const rpc = vi.fn();
  const run = async (error: unknown, found: unknown = { id: "v-2", sku: "TB-2" }) => {
    rpc.mockResolvedValue({ data: null, error });
    mocks.mockAdmin = { ...fakeDb(found).db, rpc };
    return invoke("delete", "/admin/variants/:id", { id: "v-2" });
  };

  it("deletes through admin_delete_variant and audits", async () => {
    expect(await run(null)).toEqual({ status: 200, body: { success: true } });
    expect(rpc).toHaveBeenCalledWith("admin_delete_variant", { p_variant_id: "v-2", p_actor_id: "u-owner" });
    expect(mocks.writes).toEqual([expect.objectContaining({ action: "delete_variant", details: { label: "TB-2" } })]);
  });

  it.each([
    ["ST219", 409, "variant_is_default"],
    ["ST224", 409, "variant_has_history"],
  ])("maps %s to %i %s without an audit row", async (code, status, error) => {
    expect(await run({ code, message: "refused" })).toEqual({ status, body: { error, code: error } });
    expect(mocks.writes).toHaveLength(0);
  });

  it("answers 404 for a missing variant, before or inside the RPC", async () => {
    expect((await run(null, null)).status).toBe(404);
    expect((await run({ code: "ST002", message: "gone" })).status).toBe(404);
    expect(mocks.writes).toHaveLength(0);
  });
});
