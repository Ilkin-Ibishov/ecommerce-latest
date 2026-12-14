/**
 * Pause gate for a store whose trial or paid plan has ended (bible §7, design note s15-plans-and-trial §6).
 * A paused store takes no new sales: storefront orders answer 503, till sales and new reservations 403.
 * Everything else stays open, so the owner can still read, run stock, pay and see the plan page.
 * Checked when a request runs; there is no scheduler. Fails open when the plan cannot be read,
 * so a database hiccup never blocks a paying store's sales.
 */
import type { Request, Response, NextFunction } from "express";
import { storeIdOf } from "../lib/store-scope";
import { loadPlanState } from "../lib/platform/plan-io";
import { logger } from "../lib/logger";

/** The admin paths that make a new sale or hold stock for one. POST only; matched without case, as Express routes. */
export const PAUSED_ADMIN_WRITES: ReadonlySet<string> = new Set(["/admin/counter/sales", "/admin/reservations", "/admin/orders/manual"]);

async function pauseReason(req: Request): Promise<string | null> {
  try {
    const state = await loadPlanState(storeIdOf(req));
    return state.state === "paused" ? state.pause_reason : null;
  } catch (err) {
    logger.warn({ err }, "billingGate: plan read failed, allowing request");
    return null;
  }
}

/** Storefront: POST /orders. */
export async function storefrontOrderGate(req: Request, res: Response, next: NextFunction): Promise<void> {
  const reason = await pauseReason(req);
  if (reason) {
    res.status(503).json({ error: "Store paused", reason: "store_paused", pause_reason: reason });
    return;
  }
  next();
}

/** Admin router: blocks only the new-sale writes in PAUSED_ADMIN_WRITES. */
export async function adminSaleGate(req: Request, res: Response, next: NextFunction): Promise<void> {
  const path = req.path.replace(/\/+$/, "").toLowerCase();
  if (req.method.toUpperCase() !== "POST" || !PAUSED_ADMIN_WRITES.has(path)) {
    next();
    return;
  }
  const reason = await pauseReason(req);
  if (reason) {
    res.status(403).json({ error: "Store paused", reason: "store_paused", pause_reason: reason });
    return;
  }
  next();
}
