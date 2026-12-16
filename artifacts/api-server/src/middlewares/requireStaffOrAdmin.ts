import type { Request, Response, NextFunction } from "express";
import { getAdminSupabase } from "../lib/supabase";
import { logger } from "../lib/logger";
import { createStoreDb } from "../lib/store-db";
import { storeIdOf } from "../lib/store-scope";
import { reportRequestError } from "../lib/observability";
import { verifyBearerUser } from "./verifyBearerUser";

// Staff or owner session. Attaches req.user, req.admin (service-role client) and req.userRole.
export async function requireStaffOrAdmin(req: Request, res: Response, next: NextFunction): Promise<void> {
  const user = await verifyBearerUser(req, res, { logContext: "staff/admin" });
  if (!user) return;
  const storeId = storeIdOf(req);
  const admin = getAdminSupabase(storeId);
  const db = createStoreDb(admin, storeId);
  const { data: profile, error: profileErr } = await db
    .from("users")
    .select("role")
    .eq("id", user.id)
    .maybeSingle();
  if (profileErr) {
    (req.log ?? logger).error({ err: profileErr, userId: user.id }, "Failed to load user role");
    reportRequestError(req, profileErr, "Failed to load user role");
    res.status(500).json({ error: "Failed to verify user role" });
    return;
  }
  const role = profile?.role;
  if (role !== "admin" && role !== "staff") {
    res.status(403).json({ error: "Forbidden: staff or admin required" });
    return;
  }
  req.user = { id: user.id };
  req.admin = db;
  req.userRole = role;
  next();
}

// Use after requireStaffOrAdmin on owner-only routes.
export function ownerOnly(req: Request, res: Response, next: NextFunction): void {
  if (req.userRole !== "admin") {
    res.status(403).json({ error: "Forbidden: owner only" });
    return;
  }
  next();
}
