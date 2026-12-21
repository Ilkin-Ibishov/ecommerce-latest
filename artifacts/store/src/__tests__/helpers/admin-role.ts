import type { Permission } from "@workspace/common";
import { NO_ACCESS, NO_FEATURES, legacyAccess, type AdminAccess } from "@/lib/admin-access";
import { roleState, type AdminRoleState } from "@/lib/admin-role-state";

/**
 * #541: an AdminRoleState for tests that mock useAdminRole. "admin" is the owner (every key), "staff" a seller with
 * the Seller template's keys (legacy view, as against an old API), null no session. Pass `permissions` for a store
 * role with other keys (not legacy).
 */
export function adminRoleFor(
  role: "admin" | "staff" | null,
  opts: { userId?: string | null; loading?: boolean; permissions?: readonly Permission[] } = {},
): AdminRoleState {
  const access: AdminAccess = role === null
    ? NO_ACCESS
    : opts.permissions && role === "staff"
      ? { role, storeRole: { id: "role-1", name: "Rol" }, permissions: opts.permissions, features: NO_FEATURES, legacy: false }
      : legacyAccess(role);
  return roleState(access, opts.userId ?? null, opts.loading ?? false);
}
