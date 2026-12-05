import type { Request, Response, NextFunction } from "express";
import { getAdminSupabase, getSupabase } from "../lib/supabase";

/**
 * requireAdmin: verifies the caller's Bearer token and checks `public.users.role === "admin"`.
 * - Missing or invalid/expired token → 401 (aligns with requireStaffOrAdmin; SHL-007)
 * - Valid token for a non-admin user → 403 Forbidden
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

  const { data: { user } } = await getSupabase(token).auth.getUser();
  if (!user) {
    res.status(401).json({ error: "Invalid token" });
    return;
  }

  const admin = getAdminSupabase();
  const { data: profile, error: profileError } = await admin
    .from("users")
    .select("role")
    .eq("id", user.id)
    .single();

  if (profileError || profile?.role !== "admin") {
    res.status(403).json({ error: "Forbidden" });
    return;
  }

  req.user = user;
  req.admin = admin;
  next();
}
