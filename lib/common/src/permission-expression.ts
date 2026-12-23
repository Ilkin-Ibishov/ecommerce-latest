import { isPermission, type Permission } from "./permissions";

/**
 * #543 (docs/design-notes/roles-and-permissions.md): the one engine for permission expressions, used by the API
 * route registry (artifacts/api-server/src/lib/route-permissions.ts) and the admin UI (artifacts/store/src/lib/admin-access.ts),
 * so a menu and the route it calls can never read an expression differently.
 * Syntax: "a|b" any of, "a+b" all of ("+" binds tighter than "|"), "OWNER" the store owner only, "TEAM" any team member.
 * The owner passes every expression.
 */
export type PermissionContext = { owner: boolean; has: (permission: Permission) => boolean };

/** The keys an expression names; throws on a key that is not in the catalog. */
export function expressionKeys(expression: string): Permission[] {
  if (expression === "OWNER" || expression === "TEAM") return [];
  return expression.split(/[|+]/).map((key) => {
    if (!isPermission(key)) throw new Error(`Unknown permission "${key}" in "${expression}"`);
    return key;
  });
}

export function permits(expression: string, ctx: PermissionContext): boolean {
  if (ctx.owner || expression === "TEAM") return true;
  if (expression === "OWNER") return false;
  return expression
    .split("|")
    .some((alternative) => alternative.split("+").every((key) => isPermission(key) && ctx.has(key)));
}

/**
 * #541 (rbac-v1.md §4.3): the order statuses that `orders.manage` may set; any other status (pending, cancelled)
 * also needs `orders.cancel`. Read by PATCH /admin/orders/:id/status and the order screen's status picker.
 */
export const MANAGE_ORDER_STATUSES: readonly string[] = [
  "phone_verified", "preparing", "ready_for_dispatch", "shipped", "delivered", "refused_at_delivery",
];
