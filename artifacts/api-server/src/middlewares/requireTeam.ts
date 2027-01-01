import type { Request, Response, NextFunction, RequestHandler } from "express";
import { isPermission, type Permission } from "@workspace/common";
import { logger } from "../lib/logger";
import { lazyStoreDb } from "../lib/store-db";
import { storeIdOf } from "../lib/store-scope";
import { reportRequestError } from "../lib/observability";
import { permits, routePermission } from "../lib/route-permissions";
import { verifyBearerUserAnd } from "./verifyBearerUser";

/**
 * #538 (docs/design-notes/rbac-v1.md §9.1, S38, S44): team session for the owner and every employee with a store
 * role. One RPC (get_team_access) loads the role, the store role and its permission keys on every request, so a
 * changed role applies on the next request without a new sign-in (§9.6).
 * - Missing or invalid token → 401, transient auth or DB failure → 500 (never masked as 401/403; SHL-004, SHL-007).
 * - Signed in but not the owner or a seller of this store → 403 `forbidden`.
 * The route's own check comes after it: guard("METHOD /path") reads the registry (lib/route-permissions.ts).
 */
export async function requireTeam(req: Request, res: Response, next: NextFunction): Promise<void> {
  const storeDbOnce = lazyStoreDb(req);
  const verified = await verifyBearerUserAnd(req, res, { logContext: "team" }, (userId) =>
    storeDbOnce().rpc("get_team_access", { p_user: userId }).maybeSingle(),
  );
  if (!verified) return;
  const { user, loaded: { data, error } } = verified;
  const storeId = storeIdOf(req);
  const db = storeDbOnce();
  if (error) {
    (req.log ?? logger).error({ err: error, userId: user.id }, "Failed to load team access");
    reportRequestError(req, error, "Failed to load team access");
    res.status(500).json({ error: "Failed to verify user role" });
    return;
  }
  const role = data?.role;
  if (role !== "admin" && role !== "staff") {
    res.status(403).json({ error: "forbidden" });
    return;
  }
  req.storeId = storeId;
  req.user = { id: user.id };
  req.admin = db;
  req.userRole = role;
  req.storeRole = data?.store_role_id ? { id: data.store_role_id, name: data.store_role_name ?? "" } : null;
  req.permissions = new Set((data?.permissions ?? []).filter(isPermission));
  next();
}

/**
 * The store owner: requireAdmin and requireTeam both set userRole "admin" only for the owner of this store. The one
 * place a team check reads the role name (#891); routes may call it only where no-role-name-checks allows it.
 */
export function isOwner(req: Request): boolean {
  return req.userRole === "admin";
}

/**
 * The owner holds every key; anyone else holds the keys of their store role (requireTeam). Route handlers use it for
 * a branch inside a route (§9.2); the route itself is guarded by guard() below (#543: the older requirePermission,
 * requireAll, canAny and ownerOnly helpers had no caller left and were removed).
 */
export function can(req: Request, permission: Permission): boolean {
  return isOwner(req) || req.permissions?.has(permission) === true;
}

function refuse(res: Response, error: "missing_permission" | "owner_only"): void {
  res.status(403).json({ error });
}

/** A guard built by guard(): the registry key it checks, so the router walk (tests T1, T2) can read it. */
export type RouteGuard = RequestHandler & { routeKey: string };

/**
 * The route's permission check, read from ROUTE_PERMISSIONS by its "METHOD /path" key. An unknown key throws when the
 * router module loads, so a route can never run without a registry entry.
 */
export function guard(routeKey: string): RouteGuard {
  const expression = routePermission(routeKey);
  const check = function guard(req: Request, res: Response, next: NextFunction): void {
    if (permits(expression, { owner: isOwner(req), has: (p) => can(req, p) })) {
      next();
      return;
    }
    refuse(res, expression === "OWNER" ? "owner_only" : "missing_permission");
  };
  return Object.assign(check, { routeKey });
}
