import type { Request, Response, NextFunction } from "express";
import { logger } from "../lib/logger";
import { lazyStoreDb } from "../lib/store-db";
import { reportRequestError } from "../lib/observability";
import { verifyBearerUserAnd } from "./verifyBearerUser";

// S10 (roles-and-permissions §4): a session of a user with the courier role in this store. Attaches req.user,
// req.admin (the store-scoped client) and req.userRole. Owners and sellers use the admin routes instead.
export async function requireCourier(req: Request, res: Response, next: NextFunction): Promise<void> {
  const storeDbOnce = lazyStoreDb(req);
  const verified = await verifyBearerUserAnd(req, res, { logContext: "courier" }, (userId) =>
    storeDbOnce().from("users").select("role").eq("id", userId).maybeSingle(),
  );
  if (!verified) return;
  const { user, loaded: { data: profile, error: profileErr } } = verified;
  const db = storeDbOnce();
  if (profileErr) {
    (req.log ?? logger).error({ err: profileErr, userId: user.id }, "Failed to load user role");
    reportRequestError(req, profileErr, "Failed to load user role");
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
