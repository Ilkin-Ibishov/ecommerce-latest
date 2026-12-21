import type { Request, Response, NextFunction, RequestHandler } from "express";
import { isPermission, type Permission } from "@workspace/common";
import { getAdminSupabase } from "../lib/supabase";
import { logger } from "../lib/logger";
import { createStoreDb } from "../lib/store-db";
import { storeIdOf } from "../lib/store-scope";
import { reportRequestError } from "../lib/observability";
import { permits, routePermission } from "../lib/route-permissions";
import { verifyBearerUser } from "./verifyBearerUser";

/**
 * #538 (docs/design-notes/rbac-v1.md §9.1, S38, S44): team session for the owner and every employee with a store
 * role. One RPC (get_team_access) loads the role, the store role and its permission keys on every request, so a
 * changed role applies on the next request without a new sign-in (§9.6).
 * - Missing or invalid token → 401, transient auth or DB failure → 500 (never masked as 401/403; SHL-004, SHL-007).
 * - Signed in but not the owner or a seller of this store → 403 `forbidden`.
 * The route's own check comes after it: guard("METHOD /path") reads the registry (lib/route-permissions.ts).
 */
export async function requireTeam(req: Request, res: Response, next: NextFunction): Promise<void> {
  const user = await verifyBearerUser(req, res, { logContext: "team" });
  if (!user) return;
  const storeId = storeIdOf(req);
  const db = createStoreDb(getAdminSupabase(storeId), storeId);
  const { data, error } = await db.rpc("get_team_access", { p_user: user.id }).maybeSingle();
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

/** The owner holds every key; anyone else holds the keys of their store role (requireTeam). */
export function can(req: Request, permission: Permission): boolean {
  return req.userRole === "admin" || req.permissions?.has(permission) === true;
}

export function canAny(req: Request, permissions: readonly Permission[]): boolean {
  return permissions.some((p) => can(req, p));
}

function refuse(res: Response, error: "missing_permission" | "owner_only"): void {
  res.status(403).json({ error });
}

/** Any one of the keys lets the request through. */
export function requirePermission(...anyOf: Permission[]): RequestHandler {
  return function requirePermission(req, res, next) {
    if (canAny(req, anyOf)) next();
    else refuse(res, "missing_permission");
  };
}

/** Every one of the keys is needed. */
export function requireAll(...all: Permission[]): RequestHandler {
  return function requireAll(req, res, next) {
    if (all.every((p) => can(req, p))) next();
    else refuse(res, "missing_permission");
  };
}

/** Owner-only routes behind requireTeam (§4.4). */
export function ownerOnly(req: Request, res: Response, next: NextFunction): void {
  if (req.userRole === "admin") next();
  else refuse(res, "owner_only");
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
    if (permits(expression, { owner: req.userRole === "admin", has: (p) => can(req, p) })) {
      next();
      return;
    }
    refuse(res, expression === "OWNER" ? "owner_only" : "missing_permission");
  };
  return Object.assign(check, { routeKey });
}
