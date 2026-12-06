import type { Request, Response, NextFunction } from "express";
import { getAdminSupabase, getSupabase } from "../lib/supabase";
import { resolveRequestStore } from "../lib/request-store";
import { logger } from "../lib/logger";

type UsersLookup = {
  from(t: "users"): {
    select(cols: string): {
      eq(col: string, v: string): {
        single(): Promise<{
          data: { role: string | null; store_id: string } | null;
          error: { code?: string } | null;
        }>;
      };
    };
  };
};

/**
 * requireAdmin: verifies the caller's Bearer token and checks `public.users.role === "admin"`.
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

  const admin = getAdminSupabase();
  // `users.store_id` is not in the generated types yet (regenerated after the T2 migrations).
  const { data: profile, error: profileError } = await (admin as unknown as UsersLookup)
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

  // The session is bound to the admin's own store. A request from another
  // store's host (when the host is known) is refused.
  const checkHost = process.env.NODE_ENV === "production" || Boolean(req.headers["x-store-id"]);
  const host = checkHost ? await resolveRequestStore(req) : null;
  if (host && host.storeId !== profile.store_id) {
    res.status(403).json({ error: "Forbidden" });
    return;
  }

  req.storeId = profile.store_id as string;
  req.user = { ...user, id: user.id };
  req.admin = admin;
  next();
}
