import type { RequestHandler } from "express";
import { isIpBlocked } from "../lib/ip-block";

/**
 * Refuses sign-in and sign-up calls from a blocked IP (lib/ip-block.ts). Mounted only on the code, password and
 * sign-up routes, so the shop windows and people already signed in on that IP keep working.
 */
export const ipBlockGuard: RequestHandler = async (req, res, next) => {
  if (await isIpBlocked(req.log, req.ip)) {
    res.status(403).json({ error: "ip_blocked", reason: "ip_blocked" });
    return;
  }
  next();
};
