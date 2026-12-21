import { PERMISSIONS } from "@workspace/common";

/**
 * #542: an in-memory store for the role and team route tests. Tables are arrays of rows; `from()` answers the query
 * chains the routes use (select / eq / in / order / maybeSingle / update), and `rpc()` models the F1 database functions
 * with their error codes (supabase/migrations/20261221100600, 20261221100700): the owner check (RB002), the 20-role
 * limit, names, closed sets, default and used roles, and the subset rule of §11.2 (RB001, ST043, RB020–RB025).
 */
export type Row = Record<string, unknown>;
export type Fail = { code: string; message: string; details?: string };

export const OWNER_ID = "00000000-0000-4000-8000-0000000000aa";
const REQUIRES: Record<string, string> = {
  "products.manage": "products.view", "stock.manage": "stock.view", "counter.manage": "counter.view",
  "orders.manage": "orders.view", "money.manage": "money.view", "coupons.manage": "coupons.view",
  "storefront.manage": "storefront.view", "employees.manage": "employees.view", "refunds.approve": "orders.view",
  "money.out": "money.view", "discounts.override": "counter.manage", "stock.adjust": "stock.manage",
  "orders.cancel": "orders.manage", "orders.delivery_fee": "orders.manage",
};

export function createFakeDb() {
  const tables: Record<string, Row[]> = { users: [], store_roles: [], store_role_permissions: [] };
  const calls: Array<{ fn: string; args: Record<string, unknown> }> = [];
  let nextId = 1;
  const newId = () => `10000000-0000-4000-8000-${String(nextId++).padStart(12, "0")}`;

  function from(table: string) {
    const filters: Array<(r: Row) => boolean> = [];
    let patch: Row | null = null;
    const rows = () => (tables[table] ?? []).filter((r) => filters.every((f) => f(r)));
    const b = {
      select: () => b,
      order: () => b,
      eq: (c: string, v: unknown) => (filters.push((r) => r[c] === v), b),
      in: (c: string, vs: unknown[]) => (filters.push((r) => vs.includes(r[c])), b),
      update: (p: Row) => ((patch = p), b),
      insert: (row: Row) => ((tables[table] ??= []).push(row), Promise.resolve({ data: null, error: null })),
      maybeSingle: async () => ({ data: rows()[0] ? { ...rows()[0] } : null, error: null }),
      then: (resolve: (v: unknown) => void) => {
        if (patch) for (const r of rows()) Object.assign(r, patch);
        resolve({ data: patch ? null : rows().map((r) => ({ ...r })), error: null });
      },
    };
    return b;
  }

  const keysOf = (roleId: unknown) =>
    tables.store_role_permissions.filter((l) => l.role_id === roleId).map((l) => l.permission_key as string);
  const user = (id: unknown) => tables.users.find((u) => u.id === id);
  const memberKeys = (role: unknown, storeRole: unknown): string[] =>
    role === "admin" ? [...PERMISSIONS] : role === "courier" ? ["money.manage", "orders.manage"] : role === "staff" ? keysOf(storeRole) : [];
  const fail = (code: string, details?: unknown) =>
    ({ data: null, error: { code, message: `${code} refused`, ...(details ? { details: JSON.stringify(details) } : {}) } as Fail });
  const ownerOnly = (actor: unknown) => (user(actor)?.role === "admin" ? null : fail("RB002"));

  function assertTeam(a: Row): Fail | null {
    const actor = user(a.p_actor);
    const mine = memberKeys(actor?.role, actor?.store_role_id);
    if (!mine.includes("employees.manage")) return fail("RB001").error;
    if (a.p_old_role === "admin") return fail("ST043").error;
    if (actor?.role === "admin") return null;
    if (a.p_user === a.p_actor) return fail("RB022").error;
    const old = memberKeys(a.p_old_role, a.p_old_store_role);
    if (!old.every((k) => mine.includes(k))) return fail("RB023").error;
    if (!memberKeys(a.p_new_role, a.p_new_store_role).every((k) => mine.includes(k))) return fail("RB024").error;
    if (old.includes("employees.manage")) return fail("RB025").error;
    return null;
  }

  const fns: Record<string, (a: Row) => { data: unknown; error: Fail | null }> = {
    create_store_role: (a) => {
      const refused = ownerOnly(a.p_actor);
      if (refused) return refused;
      if ((a.p_template_key == null) === (a.p_source_role_id == null)) return fail("RB016");
      if (a.p_source_role_id != null && !tables.store_roles.some((r) => r.id === a.p_source_role_id)) return fail("RB016");
      if (tables.store_roles.length >= 20) return fail("RB010");
      const name = String(a.p_name).trim();
      if (tables.store_roles.some((r) => String(r.name).toLowerCase() === name.toLowerCase())) return fail("RB011");
      const id = newId();
      tables.store_roles.push({ id, name, description: null, source_template_key: a.p_template_key ?? "seller", is_default: false });
      if (a.p_source_role_id) for (const k of keysOf(a.p_source_role_id)) tables.store_role_permissions.push({ role_id: id, permission_key: k });
      return { data: id, error: null };
    },
    save_store_role: (a) => {
      const refused = ownerOnly(a.p_actor);
      if (refused) return refused;
      if (!tables.store_roles.some((r) => r.id === a.p_role_id)) return fail("RB017");
      const next = [...new Set(a.p_permissions as string[])];
      if (next.some((k) => !(PERMISSIONS as readonly string[]).includes(k))) return fail("RB012");
      const missing = next.filter((k) => REQUIRES[k] && !next.includes(REQUIRES[k])).map((k) => ({ key: k, requires: REQUIRES[k] }));
      if (missing.length) return fail("RB013", missing);
      const old = keysOf(a.p_role_id);
      tables.store_role_permissions = tables.store_role_permissions.filter((l) => l.role_id !== a.p_role_id);
      for (const k of next) tables.store_role_permissions.push({ role_id: a.p_role_id, permission_key: k });
      const members = tables.users.filter((u) => u.store_role_id === a.p_role_id).length;
      return { data: { added: next.filter((k) => !old.includes(k)), removed: old.filter((k) => !next.includes(k)), member_count: members }, error: null };
    },
    delete_store_role: (a) => {
      const refused = ownerOnly(a.p_actor);
      if (refused) return refused;
      const role = tables.store_roles.find((r) => r.id === a.p_role_id);
      if (!role) return fail("RB017");
      if (role.is_default) return fail("RB014");
      const members = tables.users.filter((u) => u.store_role_id === a.p_role_id).map((u) => ({ id: u.id, full_name: u.full_name }));
      if (members.length) return fail("RB015", members);
      tables.store_roles = tables.store_roles.filter((r) => r !== role);
      return { data: null, error: null };
    },
    assign_store_role: (a) => {
      const target = user(a.p_user);
      if (!target) return fail("ST041");
      if (target.role !== "staff") return fail("RB020");
      if (!tables.store_roles.some((r) => r.id === a.p_role_id)) return fail("RB021");
      const refused = assertTeam({ ...a, p_old_role: "staff", p_old_store_role: target.store_role_id, p_new_role: "staff", p_new_store_role: a.p_role_id });
      if (refused) return { data: null, error: refused };
      const old = target.store_role_id;
      target.store_role_id = a.p_role_id;
      return { data: old, error: null };
    },
    rbac_assert_team_change: (a) => ({ data: null, error: assertTeam(a) }),
  };

  function rpc(fn: string, args: Row) {
    calls.push({ fn, args });
    const impl = fns[fn];
    if (!impl) throw new Error(`Unexpected rpc ${fn}`);
    return Promise.resolve(impl(args));
  }

  /** A role with keys; returns its id. */
  function addRole(name: string, keys: string[], opts: { isDefault?: boolean } = {}): string {
    const id = newId();
    tables.store_roles.push({ id, name, description: null, source_template_key: "seller", is_default: opts.isDefault ?? false });
    for (const k of keys) tables.store_role_permissions.push({ role_id: id, permission_key: k });
    return id;
  }
  function addUser(fields: { role: string; store_role_id?: string | null; full_name?: string | null; phone?: string }): string {
    const id = newId();
    tables.users.push({ id, phone: fields.phone ?? "+994501112233", full_name: fields.full_name ?? null, role: fields.role, store_role_id: fields.store_role_id ?? null });
    return id;
  }

  tables.users.push({ id: OWNER_ID, phone: "+994509990001", full_name: "Owner", role: "admin", store_role_id: null });
  return { tables: () => tables, calls, from, rpc, addRole, addUser, keysOf, user };
}

export type FakeDb = ReturnType<typeof createFakeDb>;
