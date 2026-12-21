import type { Permission } from "@workspace/common";
import {
  hasPermission, isOwner, permits, type AdminAccess, type AdminFeatures, type StoreRoleRef,
} from "@/lib/admin-access";

export type AdminUserRole = "admin" | "staff" | "courier" | "customer" | null;

/**
 * #541 (rbac-v1.md §9.5): the admin session for screens. `can(p)` answers one permission key, `allows(expr)` a
 * registry expression ("a|b", "a+b", "OWNER", "TEAM"); use the same key as the route the control calls.
 */
export interface AdminRoleState {
  role: AdminUserRole;
  userId: string | null;
  storeRole: StoreRoleRef | null;
  permissions: readonly Permission[];
  features: AdminFeatures;
  /** GET /admin/me is missing (old API): the screens keep today's role-based view. */
  legacy: boolean;
  /** The store owner: every key, plus the owner-only screens of §4.4. */
  isOwner: boolean;
  can: (permission: Permission) => boolean;
  allows: (expression: string) => boolean;
  loading: boolean;
}

/** The screen-facing state for an access (pure, so tests and the hook share it). */
export function roleState(access: AdminAccess, userId: string | null, loading: boolean): AdminRoleState {
  return {
    role: access.role,
    userId,
    storeRole: access.storeRole,
    permissions: access.permissions,
    features: access.features,
    legacy: access.legacy,
    isOwner: isOwner(access),
    can: (permission) => hasPermission(access, permission),
    allows: (expression) => permits(access, expression),
    loading,
  };
}
