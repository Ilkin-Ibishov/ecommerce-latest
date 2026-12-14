import type { Request, Response, NextFunction } from "express";
import { getAdminSupabase, getSupabase } from "../lib/supabase";
import { logger } from "../lib/logger";
import { createStoreDb } from "../lib/store-db";
import { storeIdOf } from "../lib/store-scope";

// S10 (roles-and-permissions §4): a session of a user with the courier role in this store. Attaches req.user,
// req.admin (the store-scoped client) and req.userRole. Owners and sellers use the admin routes instead.
export async function requireCourier(req: Request, res: Response, next: NextFunction): Promise<void> {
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
  const db = createStoreDb(getAdminSupabase(storeId), storeId);
  const { data: profile, error: profileErr } = await db.from("users").select("role").eq("id", user.id).maybeSingle();
  if (profileErr) {
    (req.log ?? logger).error({ err: profileErr, userId: user.id }, "Failed to load user role");
    res.status(500).json({ error: "Failed to verify user role" });
    return;
  }
  if (profile?.role !== "courier") {
    res.status(403).json({ error: "Forbidden: courier required" });
    return;
  }
  req.user = { id: user.id };
  req.admin = db;
  req.userRole = "courier";
  next();
}
