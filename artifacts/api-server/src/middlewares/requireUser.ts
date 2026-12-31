import type { Request, Response, NextFunction } from "express";
import { getAdminSupabase } from "../lib/supabase";
import { PLATFORM_SCOPE } from "../lib/service-scope";
import { createStoreDb } from "../lib/store-db";
import { storeIdOf } from "../lib/store-scope";
import { logger } from "../lib/logger";
import { reportRequestError } from "../lib/observability";
import { verifyBearerUser } from "./verifyBearerUser";

// requireUser: reproduces the prior inline 401 outcome — the user-token
// boilerplate that repeats across routes like cart.ts / orders.ts. Extracts the
// bearer token, resolves the user via Supabase auth, and short-circuits with the
// IDENTICAL `401 { error: "Unauthorized" }` shape the inline checks emit today.
// On success it attaches `req.authUser = { id }` and calls next().
export async function requireUser(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  const user = await verifyBearerUser(req, res, { logContext: "user", invalidTokenError: "Unauthorized" });
  if (!user) return;
  // A token of a user who belongs to another store is rejected. A user with no row yet passes
  // (the signup trigger creates it), as before.
  {
    const { data: row, error: rowErr } = await createStoreDb(getAdminSupabase(storeIdOf(req)), storeIdOf(req))
      .from("users")
      .select("id")
      .eq("id", user.id)
      .maybeSingle();
    if (rowErr) {
      (req.log ?? logger).error({ err: rowErr, userId: user.id }, "Failed to verify user store membership");
      reportRequestError(req, rowErr, "Failed to verify user store membership");
      res.status(500).json({ error: "Internal server error" });
      return;
    }
    if (!row) {
      const { data: other, error: otherErr } = await getAdminSupabase(PLATFORM_SCOPE).from("users").select("id").eq("id", user.id).maybeSingle();
      if (otherErr) {
        (req.log ?? logger).error({ err: otherErr, userId: user.id }, "Failed to verify cross-store user membership");
        reportRequestError(req, otherErr, "Failed to verify cross-store user membership");
        res.status(500).json({ error: "Internal server error" });
        return;
      }
      if (other) {
        res.status(403).json({ error: "Forbidden" });
        return;
      }
    }
  }
  req.authUser = { id: user.id };
  next();
}
