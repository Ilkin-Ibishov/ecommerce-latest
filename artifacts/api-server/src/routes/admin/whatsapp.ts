import { Router } from "express";
import type { z } from "zod";
import { requireAdmin } from "../../middlewares/requireAdmin";
import { validate } from "../../middlewares/validate";
import { WhatsappTestSchema } from "./schemas";
import { normalizePhone, validateAzPhone } from "../../lib/otp";
import { isNotificationAllowed, retryExistingNotification } from "../../lib/notifications";
import { sendWhatsAppTestMessage } from "../../lib/whatsapp";
import { resolveCredentials } from "../../lib/messaging-credentials";
import { sendDbError } from "../../lib/db-error";
import { writeAudit } from "../../lib/audit";
import { param } from "../../lib/param";

const router = Router();

router.get("/admin/whatsapp/status", requireAdmin, async (req, res): Promise<void> => {
  const creds = await resolveCredentials(req.storeId!);
  res.json({
    configured: Boolean(creds),
    instance: creds?.instanceId ?? "(not configured)",
  });
});

router.post("/admin/whatsapp/test", requireAdmin, validate(WhatsappTestSchema), async (req, res): Promise<void> => {
  const { phone } = req.validatedBody as z.infer<typeof WhatsappTestSchema>;
  const canonicalPhone = normalizePhone(phone);
  if (!validateAzPhone(canonicalPhone)) {
    res.status(400).json({ error: "Invalid Azerbaijan phone number" });
    return;
  }
  const result = await sendWhatsAppTestMessage(req.storeId!, canonicalPhone);
  res.json(result);
});

router.post("/admin/notifications/:id/retry", requireAdmin, async (req, res): Promise<void> => {
  const ctx = { admin: req.admin!, user: req.user! };
  const rawId = param(req, "id");
  const { data: notif, error: fetchErr } = await (ctx.admin as any)
    .from("notifications")
    .select("id, type, recipient, payload, status, attempts, store_id")
    .eq("id", rawId)
    .maybeSingle();

  if (fetchErr) {
    sendDbError(req, res, fetchErr);
    return;
  }
  // A notification of another store looks like a missing one.
  if (!notif || notif.store_id !== req.storeId) {
    res.status(404).json({ error: "Notification not found" });
    return;
  }
  if (!isNotificationAllowed(notif.type, notif.payload)) {
    res.status(409).json({ error: "notification_disabled" });
    return;
  }
  if (notif.status !== "failed") {
    res.status(409).json({ error: "Only failed notifications can be retried" });
    return;
  }

  const nextAttempts = Number(notif.attempts ?? 0) + 1;
  const { data: claimed, error: claimErr } = await (ctx.admin as any)
    .from("notifications")
    .update({
      status: "pending",
      attempts: nextAttempts,
      last_attempt_at: new Date().toISOString(),
      error_message: null,
    })
    .eq("id", rawId)
    .eq("status", "failed")
    .select("id, type, recipient, payload, status, attempts, store_id")
    .maybeSingle();

  if (claimErr) {
    sendDbError(req, res, claimErr);
    return;
  }
  if (!claimed) {
    res.status(409).json({ error: "Only failed notifications can be retried" });
    return;
  }

  const outcome = await retryExistingNotification(ctx.admin, claimed);
  writeAudit({
    admin: ctx.admin,
    req,
    actorId: ctx.user.id,
    action: "send_notification",
    entityType: "notification",
    entityId: rawId,
    details: { retry: true, ok: outcome.ok, attempts: nextAttempts },
  });
  res.json({
    success: outcome.ok,
    status: outcome.status,
    attempts: nextAttempts,
    ...(outcome.error ? { error: outcome.error } : {}),
  });
});

export default router;
