import { Router } from "express";
import { z } from "zod";
import { requireAdmin } from "../../middlewares/requireAdmin";
import { writeAudit } from "../../lib/audit";
import { sendWhatsAppTestMessage } from "../../lib/whatsapp";
import {
  deleteCredentials,
  encryptionConfigured,
  getMaskedState,
  saveCredentials,
  verifyUltraMsg,
} from "../../lib/messaging-credentials";

const router = Router();

const PutSchema = z.object({
  instance_id: z.string().regex(/^[A-Za-z0-9_-]{3,64}$/),
  token: z.string().min(8).max(128),
  sender_phone: z.string().regex(/^\+?\d{8,15}$/).optional(),
});

// The credentials belong to the admin's own store (req.storeId, set by requireAdmin).
router.get("/admin/settings/whatsapp", requireAdmin, async (req, res) => {
  return res.json(await getMaskedState(req.storeId!));
});

router.put("/admin/settings/whatsapp", requireAdmin, async (req, res) => {
  const parsed = PutSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: "invalid_input" });
  if (!encryptionConfigured()) return res.status(503).json({ error: "messaging_key_not_configured" });
  const { instance_id, token, sender_phone } = parsed.data;
  if (!(await verifyUltraMsg(instance_id, token))) {
    return res.status(422).json({ error: "whatsapp_credentials_invalid" });
  }
  await saveCredentials(req.storeId!, {
    instanceId: instance_id,
    token,
    senderPhone: sender_phone,
    updatedBy: req.user!.id,
  });
  // The audit payload carries the instance id and the token's last four characters only.
  writeAudit({
    admin: req.admin!, req, actorId: req.user!.id, action: "set_whatsapp_credentials",
    entityType: "messaging_credentials", details: { instance_id, token_last4: token.slice(-4) },
  });
  return res.json(await getMaskedState(req.storeId!));
});

router.delete("/admin/settings/whatsapp", requireAdmin, async (req, res) => {
  await deleteCredentials(req.storeId!);
  writeAudit({
    admin: req.admin!, req, actorId: req.user!.id, action: "remove_whatsapp_credentials",
    entityType: "messaging_credentials",
  });
  return res.json({ success: true });
});

// Sends only to the caller's own verified phone: no phone in the body.
router.post("/admin/settings/whatsapp/test", requireAdmin, async (req, res) => {
  const { data } = await (req.admin as any).from("users").select("phone").eq("id", req.user!.id).maybeSingle();
  if (!data?.phone) return res.status(400).json({ error: "no_verified_phone" });
  return res.json(await sendWhatsAppTestMessage(req.storeId!, data.phone));
});

export default router;
