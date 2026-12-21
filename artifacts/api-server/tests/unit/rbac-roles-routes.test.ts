import { describe, it, expect, beforeAll, afterAll, beforeEach, afterEach, vi } from "vitest";
import type { Permission } from "@workspace/common";
import { createFakeDb, OWNER_ID } from "./helpers/rbac-fake-db";
import { call, startApp, type TestSession } from "./helpers/rbac-app";

/**
 * #542 (rbac-v1.md §13.2, §14.3, §11.1; S3, S15, S16, S20, S27, S45): the role routes of routes/admin/roles.ts against a
 * fake database that models the F1 functions' refusals (helpers/rbac-fake-db.ts).
 */
const h = vi.hoisted(() => ({ session: null as unknown as TestSession }));

vi.mock("../../src/middlewares/requireTeam", async (importOriginal) => (await import("./helpers/team-mock"))
  .teamMock(await importOriginal(), (await import("./helpers/rbac-app")).sessionMiddleware(() => h.session)));

// The global catalog tables (no store_id) are read with the service client (lib/rbac-catalog.ts).
const CATALOG: Record<string, unknown[]> = {
  permissions: [
    { key: "orders.view", module: "orders", kind: "view", requires: null, sort_order: 70, label_key: "rbac.permission.orders.view" },
    { key: "orders.manage", module: "orders", kind: "manage", requires: "orders.view", sort_order: 80, label_key: "rbac.permission.orders.manage" },
  ],
  role_templates: [{ key: "seller", label_key: "rbac.template.seller", description_key: "rbac.template.seller.description", sort_order: 10 }],
  role_template_permissions: [
    { template_key: "seller", permission_key: "orders.manage" },
    { template_key: "seller", permission_key: "orders.view" },
  ],
};
vi.mock("../../src/lib/supabase", () => ({
  getAdminSupabase: () => ({
    from: (table: string) => {
      const answer = Promise.resolve({ data: CATALOG[table], error: null });
      return { select: () => Object.assign(answer, { order: () => answer }) };
    },
  }),
}));

const MANAGER_KEYS: Permission[] = ["employees.view", "employees.manage", "orders.view", "orders.manage"];
let db = createFakeDb();
let app: { base: string; close: () => Promise<void> };
const saved = process.env.RBAC_ROLE_EDITOR;

beforeAll(async () => {
  app = await startApp([(await import("../../src/routes/admin/roles")).default]);
});
afterAll(async () => app.close());
beforeEach(() => {
  db = createFakeDb();
  h.session = { userId: OWNER_ID, role: "admin", keys: [], db };
  process.env.RBAC_ROLE_EDITOR = "all";
});
afterEach(() => {
  if (saved === undefined) delete process.env.RBAC_ROLE_EDITOR;
  else process.env.RBAC_ROLE_EDITOR = saved;
});
const asEmployee = (keys: Permission[]) => {
  h.session = { userId: db.addUser({ role: "staff", store_role_id: db.addRole(`r-${keys.length}`, keys) }), role: "staff", keys, db };
};

describe("reads (employees.view)", () => {
  it("lists the catalog and the templates, keys in catalog order", async () => {
    const perms = await call(app.base, "GET", "/admin/permissions");
    expect(perms.status).toBe(200);
    expect(perms.body).toEqual(CATALOG.permissions);
    const templates = await call(app.base, "GET", "/admin/role-templates");
    expect(templates.body).toEqual([{ key: "seller", label_key: "rbac.template.seller", description_key: "rbac.template.seller.description", permissions: ["orders.view", "orders.manage"] }]);
  });

  it("lists the store roles with keys, member names and count", async () => {
    const def = db.addRole("Satıcı", ["orders.manage", "orders.view"], { isDefault: true });
    const ana = db.addUser({ role: "staff", store_role_id: def, full_name: "Ana" });
    const res = await call(app.base, "GET", "/admin/roles");
    expect(res.status).toBe(200);
    expect(res.body[0]).toEqual({
      id: def, name: "Satıcı", description: null, source_template_key: "seller", is_default: true,
      permissions: ["orders.view", "orders.manage"], member_count: 1, members: [{ id: ana, full_name: "Ana" }],
    });
  });

  it("offers only the default role when the editor is off (§14.3)", async () => {
    const def = db.addRole("Satıcı", [], { isDefault: true });
    db.addRole("Kassir", []);
    expect((await call(app.base, "GET", "/admin/roles")).body).toHaveLength(2);
    process.env.RBAC_ROLE_EDITOR = "off";
    const res = await call(app.base, "GET", "/admin/roles");
    expect(res.status).toBe(200);
    expect((res.body as Array<{ id: string }>).map((r) => r.id)).toEqual([def]);
  });

  it("refuses an employee without employees.view, and the Seller (T2)", async () => {
    asEmployee(["orders.view", "orders.manage", "stock.view", "stock.manage", "counter.view", "counter.manage", "reviews.moderate"]);
    for (const path of ["/admin/permissions", "/admin/role-templates", "/admin/roles"]) {
      expect(await call(app.base, "GET", path)).toEqual({ status: 403, body: { error: "missing_permission" } });
    }
  });
});

describe("writes: owner only, behind RBAC_ROLE_EDITOR", () => {
  it("answers 404 feature_off to the owner when the flag is off; an employee still gets 403", async () => {
    process.env.RBAC_ROLE_EDITOR = "off";
    const id = db.addRole("Kassir", []);
    expect(await call(app.base, "POST", "/admin/roles", { name: "X", template_key: "seller" })).toEqual({ status: 404, body: { error: "feature_off" } });
    expect(await call(app.base, "PUT", `/admin/roles/${id}`, { name: "X", permissions: [] })).toEqual({ status: 404, body: { error: "feature_off" } });
    expect(await call(app.base, "DELETE", `/admin/roles/${id}`)).toEqual({ status: 404, body: { error: "feature_off" } });
    asEmployee(MANAGER_KEYS);
    expect((await call(app.base, "POST", "/admin/roles", { name: "X", template_key: "seller" })).body).toEqual({ error: "owner_only" });
    expect(db.calls).toEqual([]);
  });

  it("is on only for the listed stores", async () => {
    process.env.RBAC_ROLE_EDITOR = "store-b";
    expect((await call(app.base, "POST", "/admin/roles", { name: "X", template_key: "seller" })).status).toBe(404);
    process.env.RBAC_ROLE_EDITOR = "store-b,store-a";
    expect((await call(app.base, "POST", "/admin/roles", { name: "X", template_key: "seller" })).status).toBe(201);
  });

  it("T4: a holder of employees.manage cannot create, edit or delete a role (403 owner_only)", async () => {
    const id = db.addRole("Kassir", []);
    asEmployee(MANAGER_KEYS);
    expect(await call(app.base, "POST", "/admin/roles", { name: "X", source_role_id: id })).toEqual({ status: 403, body: { error: "owner_only" } });
    expect(await call(app.base, "PUT", `/admin/roles/${id}`, { name: "X", permissions: [] })).toEqual({ status: 403, body: { error: "owner_only" } });
    expect(await call(app.base, "DELETE", `/admin/roles/${id}`)).toEqual({ status: 403, body: { error: "owner_only" } });
    expect(db.calls).toEqual([]);
  });

  it("creates from a template and from another role (S16), copying the keys", async () => {
    const created = await call(app.base, "POST", "/admin/roles", { name: " Kassir ", description: "Till", template_key: "seller" });
    expect(created.status).toBe(201);
    expect(db.calls[0]).toEqual({ fn: "create_store_role", args: { p_actor: OWNER_ID, p_name: " Kassir ", p_description: "Till", p_template_key: "seller", p_source_role_id: null } });
    const source = db.addRole("Anbar", ["stock.view", "stock.manage"]);
    const copy = await call(app.base, "POST", "/admin/roles", { name: "Anbar 2", source_role_id: source });
    expect(copy.status).toBe(201);
    expect(db.keysOf(copy.body.id)).toEqual(["stock.view", "stock.manage"]);
  });

  it("refuses not exactly one source (400 invalid_source) and a bad body (400 invalid_input)", async () => {
    expect((await call(app.base, "POST", "/admin/roles", { name: "X" })).body).toEqual({ error: "invalid_source" });
    expect((await call(app.base, "POST", "/admin/roles", { name: "X", template_key: "seller", source_role_id: OWNER_ID })).body).toEqual({ error: "invalid_source" });
    expect((await call(app.base, "POST", "/admin/roles", { name: "X", source_role_id: OWNER_ID })).body).toMatchObject({ error: "invalid_source" });
    expect((await call(app.base, "POST", "/admin/roles", { name: "   ", template_key: "seller" })).body).toEqual({ error: "invalid_input" });
    expect((await call(app.base, "POST", "/admin/roles", { name: "x".repeat(61), template_key: "seller" })).status).toBe(400);
  });

  it("refuses the 21st role and a duplicate name (409, S27)", async () => {
    db.addRole("Kassir", []);
    expect(await call(app.base, "POST", "/admin/roles", { name: "kassir", template_key: "seller" })).toEqual({ status: 409, body: { error: "role_name_taken", code: "RB011" } });
    for (let i = 2; i <= 20; i++) db.addRole(`Rol ${i}`, []);
    expect(await call(app.base, "POST", "/admin/roles", { name: "Yeni", template_key: "seller" })).toEqual({ status: 409, body: { error: "role_limit_reached", code: "RB010" } });
  });

  it("saves keys and answers the change and member count for the S20 confirmation", async () => {
    const id = db.addRole("Kassir", ["orders.view"]);
    db.addUser({ role: "staff", store_role_id: id, full_name: "Ana" });
    const res = await call(app.base, "PUT", `/admin/roles/${id}`, { name: "Kassir", permissions: ["counter.view", "counter.manage"] });
    expect(res).toEqual({ status: 200, body: { added: ["counter.view", "counter.manage"], removed: ["orders.view"], member_count: 1 } });
  });

  it("refuses an open set with the missing keys (422 invalid_permission_set, S45) and unknown keys", async () => {
    const id = db.addRole("Kassir", []);
    const open = await call(app.base, "PUT", `/admin/roles/${id}`, { name: "Kassir", permissions: ["orders.view", "orders.cancel"] });
    expect(open).toEqual({ status: 422, body: { error: "invalid_permission_set", code: "RB013", missing: [{ key: "orders.cancel", requires: "orders.manage" }] } });
    expect((await call(app.base, "PUT", `/admin/roles/${id}`, { name: "Kassir", permissions: ["orders.fly"] })).body).toEqual({ error: "unknown_permission", code: "RB012" });
    expect(db.keysOf(id)).toEqual([]);
    expect((await call(app.base, "PUT", "/admin/roles/not-a-uuid", { name: "K", permissions: [] })).status).toBe(404);
    expect((await call(app.base, "PUT", `/admin/roles/${OWNER_ID}`, { name: "K", permissions: [] })).body).toEqual({ error: "not_found", code: "RB017" });
  });

  it("deletes an empty role; refuses the default role and a role with members, naming them (S15)", async () => {
    const def = db.addRole("Satıcı", [], { isDefault: true });
    const used = db.addRole("Kassir", []);
    const ana = db.addUser({ role: "staff", store_role_id: used, full_name: "Ana" });
    const empty = db.addRole("Boş", []);
    expect(await call(app.base, "DELETE", `/admin/roles/${def}`)).toEqual({ status: 409, body: { error: "role_is_default", code: "RB014" } });
    expect(await call(app.base, "DELETE", `/admin/roles/${used}`)).toEqual({ status: 409, body: { error: "role_in_use", code: "RB015", members: [{ id: ana, full_name: "Ana" }] } });
    expect(await call(app.base, "DELETE", `/admin/roles/${empty}`)).toEqual({ status: 204, body: null });
    expect(db.tables().store_roles.map((r) => r.id)).toEqual([def, used]);
  });

  it("reads the members itself when the refusal carries no DETAIL", async () => {
    const used = db.addRole("Kassir", []);
    const ana = db.addUser({ role: "staff", store_role_id: used, full_name: "Ana" });
    db.rpc = async () => ({ data: null, error: { code: "RB015", message: "The role has members" } });
    expect((await call(app.base, "DELETE", `/admin/roles/${used}`)).body).toEqual({ error: "role_in_use", code: "RB015", members: [{ id: ana, full_name: "Ana" }] });
  });
});
