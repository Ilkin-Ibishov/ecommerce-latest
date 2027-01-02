import type { Request, Response, NextFunction } from "express";
import { sendDbError } from "../lib/db-error";

/**
 * #958 (docs/design-notes/earn-01.md): while staff_earnings_enabled is off, every EARN endpoint answers
 * HTTP 404 { "error": "not_found" }. Runs after requireTeam and before the permission guard, so a caller
 * without the route's key still sees the feature as absent.
 */
export async function staffEarningsGate(req: Request, res: Response, next: NextFunction): Promise<void> {
  const { data, error } = await req.admin!.rpc("staff_earnings_enabled", { p_store_id: req.admin!.storeId });
  if (error) {
    sendDbError(req, res, error, { logMessage: "Failed to read the staff earnings switch" });
    return;
  }
  if (data !== true) {
    res.status(404).json({ error: "not_found" });
    return;
  }
  next();
}
