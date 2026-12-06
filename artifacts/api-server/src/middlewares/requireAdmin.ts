import type { Request, Response, NextFunction } from "express";
import { getAdminSupabase, getSupabase } from "../lib/supabase";
import { logger } from "../lib/logger";
import { createStoreDb } from "../lib/store-db";
import { storeIdOf } from "../lib/store-scope";

/**
 * requireAdmin: verifies the caller's Bearer token and checks `public.users.role === "admin"` for the request's store.
 * - Missing or invalid/expired token → 401 (aligns with requireStaffOrAdmin; SHL-007)
 * - Transient auth or profile DB query failure → 500 (never masked as 401/403; SHL-007, SHL-004)
 * - Valid token for a non-admin user (including missing profile row PGRST116) → 403 Forbidden
 */
export async function requireAdmin(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  const rawAuth = req.headers.authorization;
  const token =
    typeof rawAuth === "string" && rawAuth.startsWith("Bearer ")
      ? rawAuth.slice(7).trim()
      : "";
  if (!token) {
    res.status(401).json({ error: "Unauthorized" });
    return;
  }

  const {
    data: { user },
    error: authError,
  } = await getSupabase(token).auth.getUser();
  if (
    authError &&
    (authError.name === "AuthRetryableFetchError" ||
      authError.status === undefined ||
      authError.status === 0 ||
      authError.status >= 500)
  ) {
    (req.log ?? logger).error({ err: authError }, "Auth service error while verifying admin token");
    res.status(500).json({ error: "Internal server error" });
    return;
  }
  if (!user) {
    res.status(401).json({ error: "Invalid token" });
    return;
  }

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
    res.status(500).json({ error: "Internal server error" });
    return;
  }

  if (profile?.role !== "admin") {
    res.status(403).json({ error: "Forbidden" });
    return;
  }

  // storeContext resolved the host to req.store; the lookup above is scoped to it, so an admin of another
  // store never reaches this point (403).
  req.storeId = storeIdOf(req);
  req.user = { ...user, id: user.id };
  req.admin = db;
  req.db = db;
  next();
}
