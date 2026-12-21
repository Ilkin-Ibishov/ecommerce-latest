import type { Permission } from "@workspace/common";
import type { StoreRole } from "@workspace/api-client-react";
import type { AdminRoleState } from "@/lib/admin-role-state";
import { isSubset, normalizeKeys } from "@/lib/team/permission-catalog";

/**
 * #542 (docs/design-notes/rbac-v1.md §11, §14.3; S3, S15, S27): who may do what on the Team screens. The database
 * checks every rule again (assign_store_role, change_team_member, the role RPCs); the screens mirror them so a button
 * the server would refuse is not offered.
 */
export const ROLE_LIMIT = 20;
export const ROLE_NAME_MAX = 60;

export interface TeamAbilities {
  /** The Team module (employees.view). */
  seeTeam: boolean;
  /** Add, remove, rename, give an existing role, resend invites (employees.manage, within §11.2). */
  manageMembers: boolean;
  /** Create, copy, edit and delete roles: the owner only (S3), and only while the role editor is on (§14.3). */
  editRoles: boolean;
  /** The flag is on but the user is not the owner, or the flag is off: roles are read-only. */
  roleEditorOn: boolean;
}

export function teamAbilities(state: Pick<AdminRoleState, "isOwner" | "can" | "features">): TeamAbilities {
  return {
    seeTeam: state.can("employees.view"),
    manageMembers: state.can("employees.manage"),
    editRoles: state.isOwner && state.features.role_editor,
    roleEditorOn: state.features.role_editor,
  };
}

/** §11.2 rule 6: a courier counts as holding these keys when someone who is not the owner adds, changes or removes one. */
export const COURIER_KEYS: readonly Permission[] = ["orders.manage", "money.manage"];

export interface Actor {
  isOwner: boolean;
  userId: string | null;
  permissions: readonly Permission[];
}

export interface TeamMemberRef {
  id: string;
  role: string | undefined;
  store_role?: { id: string; name: string } | null;
}

/** Why a row's role cannot be changed by this actor (null: it can). */
export type MemberLock = "self" | "owner" | "peer" | "stronger" | "view_only";

/** The keys a member holds for §11.2: a seller's store role, a courier's two keys. */
export function memberKeys(member: TeamMemberRef, roles: readonly StoreRole[]): Permission[] {
  if (member.role === "courier") return [...COURIER_KEYS];
  const role = roles.find((r) => r.id === member.store_role?.id);
  return normalizeKeys(role?.permissions ?? []);
}

export function memberLock(actor: Actor, member: TeamMemberRef, roles: readonly StoreRole[], canManage: boolean): MemberLock | null {
  if (member.role === "admin") return "owner";
  if (actor.userId !== null && member.id === actor.userId) return "self";
  if (!canManage) return "view_only";
  if (actor.isOwner) return null;
  const keys = memberKeys(member, roles);
  if (keys.includes("employees.manage")) return "peer";
  if (!isSubset(keys, actor.permissions)) return "stronger";
  return null;
}

/** §11.2 rule 4: the actor may give a role only when its keys are within their own. */
export function canGiveRole(actor: Actor, keys: readonly string[]): boolean {
  return actor.isOwner || isSubset(normalizeKeys(keys), actor.permissions);
}

export function canMakeCourier(actor: Actor): boolean {
  return canGiveRole(actor, COURIER_KEYS);
}

/** The picker's value for a member: the store role id, "courier", or "" (no role yet, the §12.2 A6 fallback). */
export const COURIER_VALUE = "courier";

export function pickerValue(member: TeamMemberRef): string {
  if (member.role === "courier") return COURIER_VALUE;
  return member.store_role?.id ?? "";
}

/** S27: the store already has the most roles it may have. */
export function roleLimitReached(roles: readonly StoreRole[]): boolean {
  return roles.length >= ROLE_LIMIT;
}

const fold = (name: string) => name.trim().toLocaleLowerCase("az");

/** The unique index on store roles compares lower(btrim(name)) (RB011 role_name_taken). */
export function roleNameTaken(roles: readonly StoreRole[], name: string, exceptId: string | null): boolean {
  const wanted = fold(name);
  return roles.some((r) => r.id !== exceptId && fold(r.name) === wanted);
}

export type RoleNameProblem = "empty" | "too_long" | "taken";

export function roleNameProblem(roles: readonly StoreRole[], name: string, exceptId: string | null): RoleNameProblem | null {
  if (!name.trim()) return "empty";
  if (name.trim().length > ROLE_NAME_MAX) return "too_long";
  return roleNameTaken(roles, name, exceptId) ? "taken" : null;
}

/** A free name for a new role: the base, else "base 2", "base 3" … (the mockup's numbering). */
export function freeRoleName(roles: readonly StoreRole[], base: string): string {
  if (!roleNameTaken(roles, base, null)) return base;
  for (let i = 2; ; i++) {
    const name = `${base} ${i}`;
    if (!roleNameTaken(roles, name, null)) return name;
  }
}

/**
 * The call a picker choice makes (§13.3): seller → seller is PUT /admin/users/:id/store-role; to or from courier is
 * PATCH /admin/users/:id/role (S18 applies there). null: nothing to do.
 */
export type Assignment =
  | { kind: "store_role"; storeRoleId: string; message: "same" }
  | { kind: "role"; body: { role: "staff" | "courier"; store_role_id?: string }; message: "to_courier" | "from_courier" | "same" };

export function assignmentFor(member: TeamMemberRef, value: string): Assignment | null {
  if (!value || value === pickerValue(member)) return null;
  if (value === COURIER_VALUE) return { kind: "role", body: { role: "courier" }, message: "to_courier" };
  if (member.role === "courier") return { kind: "role", body: { role: "staff", store_role_id: value }, message: "from_courier" };
  if (member.role === "staff" && member.store_role) return { kind: "store_role", storeRoleId: value, message: "same" };
  // A seller without a role yet (the §12.2 A6 fallback): the team route sets role and store role together.
  return { kind: "role", body: { role: "staff", store_role_id: value }, message: "same" };
}
