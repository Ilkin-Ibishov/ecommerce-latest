import { PERMISSIONS, isPermission, type Permission } from "@workspace/common";

/**
 * #541 (docs/design-notes/rbac-v1.md §9.5): what the signed-in team member may see in the admin. The source is
 * GET /admin/me; against an API without it (404) the access is derived from users.role as before (legacy).
 * Expressions use the API registry's syntax (artifacts/api-server/src/lib/route-permissions.ts): "a|b" any of,
 * "a+b" all of ("+" binds tighter), "OWNER" the owner only, "TEAM" any team member. The owner passes every one.
 */
export type TeamRole = "admin" | "staff";

export interface StoreRoleRef {
  id: string;
  name: string;
}

export interface AdminFeatures {
  role_editor: boolean;
}

export interface AdminAccess {
  role: TeamRole | null;
  storeRole: StoreRoleRef | null;
  permissions: readonly Permission[];
  features: AdminFeatures;
  /** True when GET /admin/me is missing (old API): the menu keeps today's role-based surface. */
  legacy: boolean;
}

/**
 * The Seller template (§5.1), which is exactly today's `staff` server boundary (§5.2). An old API without
 * /admin/me still guards by users.role, so a legacy seller's buttons follow these keys.
 */
export const SELLER_PERMISSIONS: readonly Permission[] = [
  "stock.view", "stock.manage", "counter.view", "counter.manage", "orders.view", "orders.manage", "reviews.moderate",
];

/**
 * §5.2 documented difference 1 (BA-1): screens a seller newly sees with store roles. Against an old API (legacy)
 * they stay hidden, so the panel behaves as today.
 */
export const LEGACY_HIDDEN_FOR_STAFF: readonly string[] = [
  "/admin/receipts", "/admin/suppliers", "/admin/categories", "/admin/comments",
];

export const NO_FEATURES: AdminFeatures = { role_editor: false };

export const NO_ACCESS: AdminAccess = { role: null, storeRole: null, permissions: [], features: NO_FEATURES, legacy: false };

/** Today's behaviour from users.role alone (old API, or no admin session context). */
export function legacyAccess(role: string | null): AdminAccess {
  if (role === "admin") return { ...NO_ACCESS, role, permissions: PERMISSIONS, legacy: true };
  if (role === "staff") return { ...NO_ACCESS, role, permissions: SELLER_PERMISSIONS, legacy: true };
  return { ...NO_ACCESS, legacy: true };
}

/** The GET /admin/me body (§13.1) as access; unknown permission keys from a newer API are ignored. */
export function accessFromSession(body: unknown): AdminAccess | null {
  if (!body || typeof body !== "object") return null;
  const me = body as Record<string, unknown>;
  if (me.role !== "admin" && me.role !== "staff") return null;
  const storeRole = me.store_role as Partial<StoreRoleRef> | null | undefined;
  const features = me.features as Partial<AdminFeatures> | null | undefined;
  return {
    role: me.role,
    storeRole: storeRole && typeof storeRole.id === "string"
      ? { id: storeRole.id, name: typeof storeRole.name === "string" ? storeRole.name : "" }
      : null,
    permissions: me.role === "admin"
      ? PERMISSIONS
      : PERMISSIONS.filter((p) => Array.isArray(me.permissions) && me.permissions.includes(p)),
    features: { role_editor: features?.role_editor === true },
    legacy: false,
  };
}

export function isOwner(access: AdminAccess): boolean {
  return access.role === "admin";
}

export function hasPermission(access: AdminAccess, permission: Permission): boolean {
  return isOwner(access) || access.permissions.includes(permission);
}

/** The keys an expression names; throws on a key outside the catalog (tests keep every UI expression valid). */
export function expressionKeys(expression: string): Permission[] {
  if (expression === "OWNER" || expression === "TEAM") return [];
  return expression.split(/[|+]/).map((key) => {
    if (!isPermission(key)) throw new Error(`Unknown permission "${key}" in "${expression}"`);
    return key;
  });
}

/** Same semantics as permits() in the API registry. */
export function permits(access: AdminAccess, expression: string): boolean {
  if (isOwner(access)) return true;
  if (access.role !== "staff") return false;
  if (expression === "TEAM") return true;
  if (expression === "OWNER") return false;
  return expression
    .split("|")
    .some((alternative) => alternative.split("+").every((key) => isPermission(key) && hasPermission(access, key)));
}

/** Same session for menus: compares what the UI reads, so a refresh with no change re-renders nothing. */
export function sameAccess(a: AdminAccess, b: AdminAccess): boolean {
  return a.role === b.role
    && a.legacy === b.legacy
    && a.storeRole?.id === b.storeRole?.id
    && a.storeRole?.name === b.storeRole?.name
    && a.features.role_editor === b.features.role_editor
    && a.permissions.length === b.permissions.length
    && a.permissions.every((p) => b.permissions.includes(p));
}
