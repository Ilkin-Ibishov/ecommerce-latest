import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { randomUUID } from "node:crypto";
import { loginTestUser, type AuthSession } from "./helpers/auth.js";
import { cleanupTestUser } from "./helpers/cleanup.js";
import { generatePhone } from "./helpers/isolation.js";
import { createTestStore, type TestStore } from "./helpers/test-store.js";

/**
 * #542 F5 API (docs/design-notes/rbac-v1.md §13.2, §13.3, §14.3, §11.2, T4) against the real database and API. Needs
 * Supabase and the API server (CI integration-e2e, where RBAC_ROLE_EDITOR is "all"). With the editor off for the store
 * the role writes must answer 404 feature_off instead, which the first test checks either way.
 * People: the owner, `hr` (a seller whose role holds employees.manage) and `ana` (a plain seller).
 * Runs in a store of its own (helpers/test-store.ts), so its roles never meet the other RBAC files' (20-role cap).
 */
const ORIGIN = `http://localhost:${process.env.PORT || "5000"}`;
const BASE = `${ORIGIN}/api`;
let store: TestStore;
let db: TestStore["db"];
const run = randomUUID().slice(0, 8);
const made: string[] = [];
const roles: string[] = [];
let owner: AuthSession;
let hr: AuthSession;
let ana: AuthSession;
let hrRole = "";
let editorOn = false;

async function call(who: AuthSession, method: string, path: string, body?: unknown) {
  const res = await fetch(`${BASE}${path}`, {
    method,
    headers: { ...store.headers, Authorization: `Bearer ${who.accessToken}`, "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  return { status: res.status, body: (text ? JSON.parse(text) : null) as Record<string, unknown> };
}
async function dbRole(name: string, template: string): Promise<string> {
  const r = await db.rpc("create_store_role", {
    p_actor: owner.userId, p_name: `${name}-${run}`, p_description: "", p_template_key: template,
    p_source_role_id: null as unknown as string,
  });
  expect(r.error).toBeNull();
  roles.push(r.data as string);
  return r.data as string;
}

beforeAll(async () => {
  store = await createTestStore("rbac-team");
  db = store.db;
  [owner, hr, ana] = await Promise.all([0, 1, 2].map(() => loginTestUser(ORIGIN, generatePhone(), store.headers)));
  made.push(owner.userId, hr.userId, ana.userId);
  expect((await db.from("users").update({ role: "admin" }).eq("id", owner.userId)).error).toBeNull();
  for (const who of [hr, ana]) {
    const r = await db.rpc("change_team_member", { p_actor: owner.userId, p_user: who.userId, p_role: "staff", p_store_role_id: null as unknown as string });
    expect(r.error).toBeNull();
  }
  // The manager template plus employees.manage: keys the Seller lacks (customers.view, money), not money.out.
  hrRole = await dbRole("manager", "manager");
  const keys = await db.from("store_role_permissions").select("permission_key").eq("role_id", hrRole);
  const saved = await db.rpc("save_store_role", {
    p_actor: owner.userId, p_role_id: hrRole, p_name: `manager-${run}`, p_description: "",
    p_permissions: [...(keys.data ?? []).map((k) => k.permission_key as string), "employees.manage"],
  });
  expect(saved.error).toBeNull();
  expect((await db.rpc("assign_store_role", { p_actor: owner.userId, p_user: hr.userId, p_role_id: hrRole })).error).toBeNull();
  editorOn = ((await call(owner, "GET", "/admin/me")).body.features as { role_editor: boolean }).role_editor;
});

afterAll(async () => {
  for (const who of [hr, ana]) {
    await db.rpc("change_team_member", { p_actor: owner.userId, p_user: who.userId, p_role: "customer", p_store_role_id: null as unknown as string });
  }
  for (const id of roles) await db.rpc("delete_store_role", { p_actor: owner.userId, p_role_id: id });
  for (const id of made) {
    await db.from("users").update({ role: "customer" }).eq("id", id);
    await cleanupTestUser(id);
  }
  await store.remove();
});

describe("role endpoints (§13.2)", () => {
  it("reads the catalog, the templates and the roles; the Seller is refused", async () => {
    expect(((await call(owner, "GET", "/admin/permissions")).body as unknown as unknown[]).length).toBe(24);
    expect(((await call(owner, "GET", "/admin/role-templates")).body as unknown as unknown[]).length).toBe(7);
    const list = (await call(owner, "GET", "/admin/roles")).body as unknown as Array<{ id: string; is_default: boolean }>;
    expect(list[0].is_default).toBe(true);
    if (!editorOn) expect(list).toHaveLength(1);
    else expect(list.some((r) => r.id === hrRole)).toBe(true);
    for (const path of ["/admin/permissions", "/admin/role-templates", "/admin/roles"]) {
      expect((await call(ana, "GET", path)).status).toBe(403);
    }
    if (!editorOn) expect(await call(owner, "POST", "/admin/roles", { name: `x-${run}`, template_key: "seller" })).toEqual({ status: 404, body: { error: "feature_off" } });
  });

  it("owner: create from a template and from a role, refuse a duplicate, an open set, the default and a used role", async () => {
    if (!editorOn) return; // covered by the feature_off check above
    const created = await call(owner, "POST", "/admin/roles", { name: `Kassir-${run}`, template_key: "cashier" });
    expect(created.status).toBe(201);
    const id = created.body.id as string;
    roles.push(id);
    const copy = await call(owner, "POST", "/admin/roles", { name: `Kassir2-${run}`, source_role_id: id });
    expect(copy.status).toBe(201);
    roles.push(copy.body.id as string);
    expect((await call(owner, "POST", "/admin/roles", { name: `kassir-${run}`, template_key: "seller" })).body.error).toBe("role_name_taken");
    const open = await call(owner, "PUT", `/admin/roles/${id}`, { name: `Kassir-${run}`, permissions: ["orders.view", "orders.cancel"] });
    expect(open.status).toBe(422);
    expect(open.body).toMatchObject({ error: "invalid_permission_set", missing: [{ key: "orders.cancel", requires: "orders.manage" }] });
    const saved = await call(owner, "PUT", `/admin/roles/${id}`, { name: `Kassir-${run}`, permissions: ["counter.view"] });
    expect(saved.status).toBe(200);
    expect(saved.body.member_count).toBe(0);
    const def = ((await call(owner, "GET", "/admin/roles")).body as unknown as Array<{ id: string; is_default: boolean }>).find((r) => r.is_default)!;
    expect((await call(owner, "DELETE", `/admin/roles/${def.id}`)).body.error).toBe("role_is_default");
    const used = await call(owner, "DELETE", `/admin/roles/${hrRole}`);
    expect(used.status).toBe(409);
    expect(used.body.members).toEqual(expect.arrayContaining([expect.objectContaining({ id: hr.userId })])); // tests run shuffled
    expect((await call(owner, "DELETE", `/admin/roles/${copy.body.id as string}`)).status).toBe(204);
    const audit = await db.from("audit_log").select("changes").eq("action", "delete_store_role").eq("entity_id", copy.body.id as string);
    expect(audit.data?.[0]?.changes).toMatchObject({ name: `Kassir2-${run}` });
  });

  it("T4: a holder of employees.manage cannot create, edit or delete a role", async () => {
    for (const [method, path] of [["POST", "/admin/roles"], ["PUT", `/admin/roles/${hrRole}`], ["DELETE", `/admin/roles/${hrRole}`]]) {
      const res = await call(hr, method, path, { name: "x", template_key: "seller", permissions: [] });
      expect(`${method} ${res.status} ${String(res.body.error)}`).toBe(`${method} 403 owner_only`);
    }
  });
});

describe("team members (§13.3, §11.2)", () => {
  it("assigns a store role and renames, as the owner and within the subset rule", async () => {
    const cashier = await dbRole("cashier", "cashier");
    const res = await call(owner, "PUT", `/admin/users/${ana.userId}/store-role`, { store_role_id: cashier });
    expect(res.status).toBe(200);
    expect(res.body.store_role_id).toBe(cashier);
    expect((await call(hr, "PATCH", `/admin/users/${ana.userId}`, { full_name: `Ana ${run}` })).status).toBe(200);
    expect((await db.from("users").select("full_name").eq("id", ana.userId).single()).data?.full_name).toBe(`Ana ${run}`);
  });

  it("T4: refuses rules 1–5 to a holder of employees.manage", async () => {
    const accountant = await dbRole("accountant", "accountant"); // money.out: the manager template lacks it
    expect((await call(hr, "PATCH", `/admin/users/${hr.userId}`, { full_name: "x" })).body.error).toBe("cannot_change_own_role");
    expect((await call(hr, "PATCH", `/admin/users/${owner.userId}`, { full_name: "x" })).body.error).toBe("cannot_demote_admin");
    expect((await call(hr, "PUT", `/admin/users/${ana.userId}/store-role`, { store_role_id: accountant })).body.error).toBe("cannot_assign_stronger_role");
    expect((await call(owner, "PUT", `/admin/users/${ana.userId}/store-role`, { store_role_id: accountant })).status).toBe(200);
    expect((await call(hr, "PATCH", `/admin/users/${ana.userId}`, { full_name: "x" })).body.error).toBe("target_stronger_than_actor");
    expect((await call(owner, "PUT", `/admin/users/${ana.userId}/store-role`, { store_role_id: hrRole })).status).toBe(200);
    expect((await call(hr, "PATCH", `/admin/users/${ana.userId}`, { full_name: "x" })).body.error).toBe("target_manages_employees");
    expect((await call(ana, "PUT", `/admin/users/${hr.userId}/store-role`, { store_role_id: hrRole })).body.error).toBe("target_manages_employees");
  });
});
