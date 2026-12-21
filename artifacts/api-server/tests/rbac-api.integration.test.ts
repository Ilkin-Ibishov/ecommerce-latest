import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { randomUUID } from "node:crypto";
import { loginTestUser, type AuthSession } from "./helpers/auth.js";
import { cleanupTestUser } from "./helpers/cleanup.js";
import { generatePhone } from "./helpers/isolation.js";
import { createTestStore, type TestStore } from "./helpers/test-store.js";
import { ROUTE_PERMISSIONS, permits } from "../src/lib/route-permissions";
import { ROUTE_GUARDS } from "./unit/route-guard-table";

/**
 * #538 F2 (docs/design-notes/rbac-v1.md §15.1 T2, T3, T4, T6, §13.1) against the real database and API. Needs Supabase
 * and the API server (CI integration-e2e). One employee is moved between store roles (a staff seat is taken once).
 * - T3: for each template, a read per module: allowed where the template holds the key, 403 otherwise.
 * - T4: the owner never gets 403 on a team route probe.
 * - T6: removing a key from the role makes the next call 403 without a new sign-in.
 * - T2 (reads): the Seller gets the pre-F2 staff answer on every GET route of the frozen table. Writes are covered at
 *   route level by tests/unit/rbac-seller-parity.test.ts, so this test sends no write a seller could perform.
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
let member: AuthSession;

const call = (who: AuthSession, method: string, path: string) =>
  fetch(`${BASE}${path}`, { method, headers: { ...store.headers, Authorization: `Bearer ${who.accessToken}`, "Content-Type": "application/json" } });

async function newRole(template: string): Promise<string> {
  const r = await db.rpc("create_store_role", {
    p_actor: owner.userId, p_name: `${template}-${run}-${roles.length + 1}`, p_description: "", p_template_key: template,
    p_source_role_id: null as unknown as string,
  });
  expect(r.error).toBeNull();
  roles.push(r.data as string);
  return r.data as string;
}
async function useRole(roleId: string): Promise<void> {
  expect((await db.rpc("assign_store_role", { p_actor: owner.userId, p_user: member.userId, p_role_id: roleId })).error).toBeNull();
}
async function keysOf(roleId: string): Promise<Set<string>> {
  const { data } = await db.from("store_role_permissions").select("permission_key").eq("role_id", roleId);
  return new Set((data ?? []).map((r) => r.permission_key as string));
}

// One read per module (and per sensitive key that guards a read), by its registry entry.
const PROBES: Array<{ module: string; path: string; key: string }> = [
  { module: "products", path: "/admin/products", key: "GET /admin/products" },
  { module: "stock", path: "/admin/suppliers", key: "GET /admin/suppliers" },
  { module: "counter", path: "/admin/counter/settings", key: "GET /admin/counter/settings" },
  { module: "orders", path: "/admin/couriers", key: "GET /admin/couriers" },
  { module: "money", path: "/admin/money/summary", key: "GET /admin/money/summary" },
  { module: "coupons", path: "/admin/coupons", key: "GET /admin/coupons" },
  { module: "storefront", path: "/admin/banners", key: "GET /admin/banners" },
  { module: "employees", path: "/admin/users?role=team", key: "GET /admin/users" },
  { module: "reviews", path: "/admin/comments", key: "GET /admin/comments" },
  { module: "stock.adjust", path: "/admin/inventory/signals/reorder", key: "GET /admin/inventory/signals/reorder" },
  { module: "refunds.approve", path: "/admin/reservations/aged", key: "GET /admin/reservations/aged" },
  { module: "owner", path: "/admin/settings", key: "GET /admin/settings" },
];
const TEMPLATES = ["seller", "cashier", "order_desk", "stockkeeper", "marketer", "accountant", "manager"];

beforeAll(async () => {
  store = await createTestStore("rbac-api");
  db = store.db;
  owner = await loginTestUser(ORIGIN, generatePhone(), store.headers);
  member = await loginTestUser(ORIGIN, generatePhone(), store.headers);
  made.push(owner.userId, member.userId);
  expect((await db.from("users").update({ role: "admin" }).eq("id", owner.userId)).error).toBeNull();
  const added = await db.rpc("change_team_member", {
    p_actor: owner.userId, p_user: member.userId, p_role: "staff", p_store_role_id: null as unknown as string,
  });
  expect(added.error).toBeNull();
});

afterAll(async () => {
  await db.rpc("change_team_member", {
    p_actor: owner.userId, p_user: member.userId, p_role: "customer", p_store_role_id: null as unknown as string,
  });
  for (const id of roles) await db.rpc("delete_store_role", { p_actor: owner.userId, p_role_id: id });
  for (const id of made) {
    await db.from("users").update({ role: "customer" }).eq("id", id);
    await cleanupTestUser(id);
  }
  await store.remove();
});

describe("T3: each template, a read per module", () => {
  for (const template of TEMPLATES) {
    it(`${template}: allowed where the template holds the key, 403 otherwise`, async () => {
      const roleId = await newRole(template);
      await useRole(roleId);
      const keys = await keysOf(roleId);
      const me = (await (await call(member, "GET", "/admin/me")).json()) as { role: string; permissions: string[]; store_role: { id: string } };
      expect(me.role).toBe("staff");
      expect(me.store_role.id).toBe(roleId);
      expect(new Set(me.permissions)).toEqual(keys);
      for (const probe of PROBES) {
        const expression = ROUTE_PERMISSIONS[probe.key];
        const allowed = permits(expression, { owner: false, has: (p) => keys.has(p) });
        const res = await call(member, "GET", probe.path);
        if (allowed) expect(`${probe.module}: ${res.status}`).not.toBe(`${probe.module}: 403`);
        else {
          expect(`${probe.module}: ${res.status}`).toBe(`${probe.module}: 403`);
          expect(((await res.json()) as { error: string }).error).toBe(expression === "OWNER" ? "owner_only" : "missing_permission");
        }
      }
    });
  }
});

describe("T4: the owner", () => {
  it("never gets 403 on a team route probe, and /admin/me lists every key", async () => {
    for (const probe of PROBES) expect(`${probe.path}: ${(await call(owner, "GET", probe.path)).status}`).not.toMatch(/: 403$/);
    const me = (await (await call(owner, "GET", "/admin/me")).json()) as { role: string; permissions: string[]; store_role: unknown };
    expect(me.role).toBe("admin");
    expect(me.permissions).toHaveLength(24);
    expect(me.store_role).toBeNull();
  });
});

describe("T6: a removed key applies on the next request", () => {
  it("drops stock.view from the role: the next call is 403, no new sign-in", async () => {
    const roleId = await newRole("stockkeeper");
    await useRole(roleId);
    expect((await call(member, "GET", "/admin/suppliers")).status).toBe(200);
    const saved = await db.rpc("save_store_role", {
      p_actor: owner.userId, p_role_id: roleId, p_name: `stockkeeper-${run}-t6`, p_description: "", p_permissions: ["coupons.view"],
    });
    expect(saved.error).toBeNull();
    const res = await call(member, "GET", "/admin/suppliers");
    expect(res.status).toBe(403);
    expect(((await res.json()) as { error: string }).error).toBe("missing_permission");
  });
});

describe("T2 (reads): a Seller gets the pre-F2 staff answer on every GET route", () => {
  it("allowed where staff was allowed, 403 where only the owner was", async () => {
    await useRole(await newRole("seller"));
    const id = randomUUID();
    const wrong: string[] = [];
    for (const [key, guard] of Object.entries(ROUTE_GUARDS)) {
      if (!key.startsWith("GET ")) continue;
      for (const path of key.slice(4).split(",")) {
        const url = path.replace(/:[A-Za-z]+/g, id);
        const status = (await call(member, "GET", url)).status;
        if ((guard === "seller") === (status === 403)) wrong.push(`${path}: ${guard} → ${status}`);
      }
    }
    expect(wrong).toEqual([]);
  });
});
