import type { Permission } from "@workspace/common";
import type { StoreDb } from "./store-db";

/**
 * #538 (docs/design-notes/rbac-v1.md §13.3): helpers for the team member routes in routes/admin/users.ts.
 */

export type StoreRoleRef = { id: string; name: string };

/** GET /admin/users: customers need customers.view, team rows employees.view, the unfiltered list both. */
export function userListPermissions(role: string | undefined): Permission[] {
  if (role === "customer") return ["customers.view"];
  if (role) return ["employees.view"];
  return ["employees.view", "customers.view"];
}

/** The names of the given store roles, by id. */
export async function storeRolesById(
  db: StoreDb,
  ids: readonly (string | null | undefined)[],
): Promise<{ roles: Map<string, StoreRoleRef>; error: { message: string; code?: string } | null }> {
  const wanted = [...new Set(ids.filter((id): id is string => typeof id === "string"))];
  const roles = new Map<string, StoreRoleRef>();
  if (wanted.length === 0) return { roles, error: null };
  const { data, error } = await db.from("store_roles").select("id, name").in("id", wanted);
  for (const r of data ?? []) roles.set(r.id, { id: r.id, name: r.name });
  return { roles, error };
}

/**
 * Adds or changes a team member through change_team_member (§8.1, §11): the subset rule, S18 and S19, then
 * set_user_role. A seller without `storeRoleId` keeps their store role, or gets the store's default role.
 */
export function changeTeamMember(
  db: StoreDb,
  args: { actorId: string; userId: string; role: string; storeRoleId?: string | null },
) {
  return db.rpc("change_team_member", {
    p_actor: args.actorId,
    p_user: args.userId,
    p_role: args.role,
    // The generated type says string; the function takes NULL for "the default or current role".
    p_store_role_id: (args.storeRoleId ?? null) as string,
  });
}

/** The member's store role after a change (null for a courier or a customer). */
export async function memberStoreRole(
  db: StoreDb,
  userId: string,
): Promise<{ storeRole: StoreRoleRef | null; error: { message: string; code?: string } | null }> {
  const { data, error } = await db.from("users").select("store_role_id").eq("id", userId).maybeSingle();
  if (error || !data?.store_role_id) return { storeRole: null, error };
  const { roles, error: rolesError } = await storeRolesById(db, [data.store_role_id]);
  return { storeRole: roles.get(data.store_role_id) ?? null, error: rolesError };
}

export type TeamTarget = { id: string; role: string; store_role_id: string | null };

/**
 * #542 (§11.2, S14, S24): the subset rule for an action on a member that does not change their role (rename, resend
 * invite). rbac_assert_team_change with the same old and new role: the actor needs employees.manage (RB001); the owner
 * is never the target (ST043); someone else than the owner may not act on themselves (RB022), on someone with keys
 * they lack (RB023, a courier counting as orders.manage + money.manage) or on a peer who manages employees (RB025).
 * S18 and S19 do not apply because the role stays.
 */
export function assertTeamAction(db: StoreDb, actorId: string, target: TeamTarget) {
  return db.rpc("rbac_assert_team_change", {
    p_actor: actorId,
    p_user: target.id,
    p_old_role: target.role,
    // The generated type says string; a courier has no store role (NULL).
    p_old_store_role: target.store_role_id as string,
    p_new_role: target.role,
    p_new_store_role: target.store_role_id as string,
  });
}

/** A seller or courier of the store by id (null when there is none, or the user is a customer or the owner). */
export async function findTeamMember(
  db: StoreDb,
  userId: string,
): Promise<{ member: (TeamTarget & { phone: string | null; full_name: string | null }) | null; owner: boolean; error: { message: string; code?: string } | null }> {
  const { data, error } = await db
    .from("users")
    .select("id, phone, full_name, role, store_role_id")
    .eq("id", userId)
    .maybeSingle();
  if (error || !data) return { member: null, owner: false, error };
  if (data.role !== "staff" && data.role !== "courier") return { member: null, owner: data.role === "admin", error: null };
  return { member: data, owner: false, error: null };
}
