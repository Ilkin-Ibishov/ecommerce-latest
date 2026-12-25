import { Router, type Request, type Response } from "express";
import { requireAdmin } from "../../middlewares/requireAdmin";
import { storeIdOf } from "../../lib/store-scope";
import { sendDbError } from "../../lib/db-error";
import { param } from "../../lib/param";
import { deletePassword, recordAuthEvent, revokeSessions } from "../../lib/auth-security";
import { reportRequestError } from "../../lib/observability";
import { writeAudit } from "../../lib/audit";

/**
 * Owner clears a seller's or courier's password (design note password-sign-in.md §5): the password is removed and
 * every session of that person ends, so a lost phone or a password that leaked stops working at once. The person
 * sets a new password with a WhatsApp code at the next sign-in. The owner's own password is never cleared here.
 */
const router = Router();

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const RESETTABLE_ROLES: ReadonlySet<string> = new Set(["staff", "courier"]);

router.post("/admin/users/:id/reset-password", requireAdmin, async (req: Request, res: Response): Promise<void> => {
  const id = param(req, "id");
  if (!id || !UUID_REGEX.test(id)) {
    res.status(404).json({ error: "not_found" });
    return;
  }
  const { data: target, error } = await req.admin!.from("users").select("id, role").eq("id", id).maybeSingle();
  if (error) {
    sendDbError(req, res, error, { logMessage: "Failed to find user for password reset" });
    return;
  }
  if (!target) {
    res.status(404).json({ error: "not_found" });
    return;
  }
  if (!RESETTABLE_ROLES.has(target.role)) {
    res.status(400).json({ error: "not_staff" });
    return;
  }

  const storeId = storeIdOf(req);
  try {
    await deletePassword(storeId, target.id);
  } catch (err) {
    req.log.error({ err }, "staff password reset failed");
    reportRequestError(req, err, "Staff password reset failed");
    res.status(500).json({ error: "reset_failed" });
    return;
  }
  if (!(await revokeSessions(req.log, target.id))) {
    reportRequestError(req, new Error("Failed to revoke sessions during password reset"), "Failed to revoke sessions");
    res.status(500).json({ error: "reset_failed" });
    return;
  }
  await recordAuthEvent(req.log, storeId, "staff_password_reset", { userId: target.id, actorId: req.user!.id, ip: req.ip });
  // #653: the owner sees in Kim nə etdi whose password was reset (the name is added by the database).
  writeAudit({ admin: req.admin!, req, actorId: req.user!.id, action: "reset_staff_password", entityType: "user", entityId: target.id });
  await recordAuthEvent(req.log, storeId, "sessions_revoked", { userId: target.id, actorId: req.user!.id, ip: req.ip });
  res.status(200).json({ success: true });
  return;
});

export default router;
