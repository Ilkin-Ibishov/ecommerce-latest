import { Router } from "express";
import type { z } from "zod";
import { requireAdmin } from "../../middlewares/requireAdmin";
import { validate } from "../../middlewares/validate";
import { WhatsappTestSchema } from "./schemas";
import { normalizePhone, validateAzPhone } from "../../lib/otp";
import { queueNotification } from "../../lib/notifications";
import { sendWhatsAppTestMessage, isWhatsAppConfigured, getWhatsAppInstance } from "../../lib/whatsapp";

const router = Router();

router.get("/admin/whatsapp/status", requireAdmin, async (req, res): Promise<void> => {
  res.json({
    configured: isWhatsAppConfigured(),
    instance: getWhatsAppInstance(),
  });
});

router.post("/admin/whatsapp/test", requireAdmin, validate(WhatsappTestSchema), async (req, res): Promise<void> => {
  const { phone } = req.validatedBody as z.infer<typeof WhatsappTestSchema>;
  const canonicalPhone = normalizePhone(phone);
  if (!validateAzPhone(canonicalPhone)) {
    res.status(400).json({ error: "Invalid Azerbaijan phone number" });
    return;
  }
  const result = await sendWhatsAppTestMessage(canonicalPhone);
  res.json(result);
});

router.post("/admin/notifications/:id/retry", requireAdmin, async (req, res) => {
  const ctx = { admin: req.admin!, user: req.user! };
  const rawId = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
  const { data: notif } = await (ctx.admin as any)
    .from("notifications")
    .select("*")
    .eq("id", rawId)
    .single();
  if (!notif) return res.status(404).json({ error: "Notification not found" });
  // Re-queue using existing infrastructure — fire and forget
  queueNotification({
    userId: notif.user_id ?? undefined,
    type: notif.type,
    recipient: notif.recipient,
    payload: notif.payload,
  }).catch(() => {});
  return res.json({ success: true });
});

export default router;
