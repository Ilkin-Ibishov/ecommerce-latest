import type { Request, Response, NextFunction } from "express";
import { getAdminSupabase, getSupabase } from "../lib/supabase";
import { logger } from "../lib/logger";
import { createStoreDb } from "../lib/store-db";
import { storeIdOf } from "../lib/store-scope";

// Staff or owner session. Attaches req.user, req.admin (service-role client) and req.userRole.
export async function requireStaffOrAdmin(req: Request, res: Response, next: NextFunction): Promise<void> {
  const token = req.headers.authorization?.replace("Bearer ", "");
  if (!token) {
    res.status(401).json({ error: "Unauthorized" });
    return;
  }
  const { data: { user }, error: authErr } = await getSupabase(token).auth.getUser();
  if (authErr || !user) {
    res.status(401).json({ error: "Invalid token" });
    return;
  }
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
  req.db = db;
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
