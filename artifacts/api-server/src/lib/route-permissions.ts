import { isPermission, type Permission } from "@workspace/common";
import { CATALOG_ROUTES } from "./route-permissions/catalog";
import { STOCK_ROUTES } from "./route-permissions/stock";
import { MONEY_ROUTES } from "./route-permissions/money";
import { ORDER_ROUTES } from "./route-permissions/orders";
import { TEAM_AND_OWNER_ROUTES } from "./route-permissions/owner";

/**
 * #538 (docs/design-notes/rbac-v1.md §9.1, Appendix A): the single route → permission registry, keyed "METHOD /path"
 * exactly as the route is declared. Expression syntax: "a|b" any of, "a+b" all of ("+" binds tighter than "|"),
 * "OWNER" the store owner only (§4.4), "TEAM" any team member. The owner passes every expression.
 * Each team route declares `requireTeam, guard("METHOD /path")` (owner-only routes may keep requireAdmin);
 * tests/unit/admin-route-guards.test.ts walks the router and keeps routes and entries one to one (T1).
 * The DB function registry (RPC_PERMISSIONS) is a separate file of phase F3.
 */
export const ROUTE_PERMISSIONS: Readonly<Record<string, string>> = Object.freeze({
  ...CATALOG_ROUTES,
  ...STOCK_ROUTES,
  ...MONEY_ROUTES,
  ...ORDER_ROUTES,
  ...TEAM_AND_OWNER_ROUTES,
});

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

/** The expression of a registered route; throws for an unregistered key or an unknown permission. */
export function routePermission(routeKey: string): string {
  const expression = ROUTE_PERMISSIONS[routeKey];
  if (expression === undefined) throw new Error(`No ROUTE_PERMISSIONS entry for "${routeKey}"`);
  expressionKeys(expression);
  return expression;
}
