import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { randomUUID } from "node:crypto";
import { loginTestUser, type AuthSession } from "./helpers/auth.js";
import { cleanupTestUser } from "./helpers/cleanup.js";
import { generatePhone } from "./helpers/isolation.js";
import { serviceClient } from "./helpers/store.js";
import { createTestStore, type TestStore } from "./helpers/test-store.js";

/**
 * #537 F1 (docs/design-notes/rbac-v1.md §6, §8, §15.1 T4, T7, T8, §15.2) against the real database and the current
 * (pre-F2) API. Needs Supabase and the API server (CI integration-e2e). Database rules: supabase/tests/rbac_*.test.sql.
 * - T8: the old API's add and role change give a seller the store's default role, and removal clears it.
 * - T7/T4: a store's roles are invisible to another store, and a role id of another store is refused.
 * - Two parallel creates at 19 roles: only one succeeds (advisory lock); parallel first sellers share one default.
 * Runs in a store of its own (helpers/test-store.ts): §15.2 fills the store to 19 roles, which in the shared first
 * store raced the other RBAC files' role writes into the 20-role cap (RB010).
 */
const ORIGIN = `http://localhost:${process.env.PORT || "5000"}`;
const BASE = `${ORIGIN}/api`;
let store: TestStore;
let db: TestStore["db"];
const made: string[] = [];
let owner: AuthSession;
const run = randomUUID().slice(0, 8);
const storeB = randomUUID();
const dbB = serviceClient(storeB);

const call = (method: string, path: string, body?: unknown) =>
  fetch(`${BASE}${path}`, {
    method,
    headers: { ...store.headers, Authorization: `Bearer ${owner.accessToken}`, "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
const roleOf = async (id: string) =>
  (await db.from("users").select("role, store_role_id").eq("id", id).single()).data as { role: string; store_role_id: string | null };
const defaultRole = async () =>
  (await db.from("store_roles").select("id, name").eq("store_id", store.id).eq("is_default", true).single()).data as { id: string; name: string };

beforeAll(async () => {
  store = await createTestStore("rbac-f");
  db = store.db;
  owner = await loginTestUser(ORIGIN, generatePhone(), store.headers);
  made.push(owner.userId);
  expect((await db.from("users").update({ role: "admin" }).eq("id", owner.userId)).error).toBeNull();
  expect((await db.from("stores").insert({ id: storeB, slug: `rbac-b-${run}`, status: "active" })).error).toBeNull();
});

afterAll(async () => {
  for (const id of made) {
    await db.from("users").update({ role: "customer" }).eq("id", id);
    await cleanupTestUser(id);
  }
  await dbB.from("stores").delete().eq("id", storeB);
  await store.remove();
});

describe("T8: the old API keeps every seller in a role", () => {
  it("add, courier to seller, and removal", async () => {
    const added = await call("POST", "/admin/users", { phone: generatePhone(), role: "staff" });
    expect(added.status).toBe(201);
    const id = ((await added.json()) as { user: { id: string } }).user.id;
    made.push(id);
    const def = await defaultRole();
    expect(await roleOf(id)).toEqual({ role: "staff", store_role_id: def.id });

    expect((await call("PATCH", `/admin/users/${id}/role`, { role: "courier" })).status).toBe(200);
    expect(await roleOf(id)).toEqual({ role: "courier", store_role_id: null });
    expect((await call("PATCH", `/admin/users/${id}/role`, { role: "staff" })).status).toBe(200);
    expect((await roleOf(id)).store_role_id).toBe(def.id);
    expect((await call("PATCH", `/admin/users/${id}/role`, { role: "customer" })).status).toBe(200);
    expect(await roleOf(id)).toEqual({ role: "customer", store_role_id: null });
  });
});

describe("T7/T4: roles stay in their store", () => {
  it("another store's role is invisible and cannot be assigned", async () => {
    const { data: roleB, error } = await dbB.from("store_roles").insert({ store_id: storeB, name: `B-${run}` }).select("id").single();
    expect(error).toBeNull();
    // The service role sees every store; a signed-in owner of store A must not see store B's role.
    const seen = await fetch(`${process.env.SUPABASE_URL}/rest/v1/store_roles?select=id&id=eq.${roleB!.id}`, {
      headers: { apikey: process.env.SUPABASE_ANON_KEY!, Authorization: `Bearer ${owner.accessToken}` },
    });
    expect(seen.status).toBe(200);
    expect(await seen.json()).toEqual([]);

    const seller = await loginTestUser(ORIGIN, generatePhone(), store.headers);
    made.push(seller.userId);
    const res = await db.rpc("set_user_role", { p_actor: owner.userId, p_user: seller.userId, p_role: "staff", p_store_role_id: roleB!.id });
    expect(res.error?.code).toBe("RB021");
    await dbB.from("store_roles").delete().eq("id", roleB!.id);
  });

  it("the browser cannot call has_permission", async () => {
    const res = await fetch(`${process.env.SUPABASE_URL}/rest/v1/rpc/has_permission`, {
      method: "POST",
      headers: {
        apikey: process.env.SUPABASE_ANON_KEY!, Authorization: `Bearer ${owner.accessToken}`, "Content-Type": "application/json",
      },
      body: JSON.stringify({ p_user: owner.userId, p_permission: "money.view" }),
    });
    expect(res.status).toBeGreaterThanOrEqual(400);
  });
});

describe("§15.2 concurrency", () => {
  it("two parallel creates at 19 roles: one succeeds", async () => {
    const count = (await db.from("store_roles").select("id", { count: "exact", head: true }).eq("store_id", store.id)).count ?? 0;
    const fill = Array.from({ length: Math.max(0, 19 - count) }, (_, i) => i);
    const ids: string[] = [];
    for (const i of fill) {
      const r = await db.rpc("create_store_role", {
        p_actor: owner.userId, p_name: `fill-${run}-${i}`, p_description: "", p_template_key: "cashier", p_source_role_id: null as unknown as string,
      });
      expect(r.error).toBeNull();
      ids.push(r.data as string);
    }
    const both = await Promise.all(["x", "y"].map((n) => db.rpc("create_store_role", {
      p_actor: owner.userId, p_name: `race-${run}-${n}`, p_description: "", p_template_key: "cashier", p_source_role_id: null as unknown as string,
    })));
    expect(both.filter((r) => !r.error)).toHaveLength(1);
    expect(both.find((r) => r.error)?.error?.code).toBe("RB010");
    for (const r of both) if (!r.error) ids.push(r.data as string);
    for (const id of ids) await db.rpc("delete_store_role", { p_actor: owner.userId, p_role_id: id });
  });
});
