import type { Request, Response, NextFunction } from "express";
import { getAdminSupabase } from "../lib/supabase";
import { logger } from "../lib/logger";
import { createStoreDb } from "../lib/store-db";
import { storeIdOf } from "../lib/store-scope";
import { reportRequestError } from "../lib/observability";
import { verifyBearerUser } from "./verifyBearerUser";

/**
 * requireAdmin: verifies the caller's Bearer token and checks `public.users.role === "admin"` for the request's store.
 * - Missing or invalid/expired token → 401 (aligns with requireStaffOrAdmin; SHL-007)
 * - Transient auth or profile DB query failure → 500 (never masked as 401/403; SHL-007, SHL-004)
 * - Valid token for a non-admin user (including missing profile row PGRST116) → 403 `owner_only`
 * #538 (rbac-v1.md §4.4, §9.1, S38): it guards the owner-only routes; every other team route uses requireTeam.
 */
export async function requireAdmin(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  const user = await verifyBearerUser(req, res, { logContext: "admin" });
  if (!user) return;

  const storeId = storeIdOf(req);
  const admin = getAdminSupabase(storeId);
  const db = createStoreDb(admin, storeId);
  // A user of another store has no row here, so it is rejected with 403 below.
  const { data: profile, error: profileError } = await db
    .from("users")
    .select("role, store_id")
    .eq("id", user.id)
    .single();

  if (profileError && profileError.code !== "PGRST116") {
    (req.log ?? logger).error({ err: profileError }, "Failed to verify admin role");
    reportRequestError(req, profileError, "Failed to verify admin role");
    res.status(500).json({ error: "Internal server error" });
    return;
  }

  if (profile?.role !== "admin") {
    res.status(403).json({ error: "owner_only" });
    return;
  }

  // storeContext resolved the host to req.store; the lookup above is scoped to it, so an admin of another
  // store never reaches this point (403).
  req.storeId = storeIdOf(req);
  req.user = { ...user, id: user.id };
  req.admin = db;
  req.userRole = "admin";
  next();
}
