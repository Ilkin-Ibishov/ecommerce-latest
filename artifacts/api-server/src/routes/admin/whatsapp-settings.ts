import { Router } from "express";
import { SaveWhatsappSettingsBody } from "@workspace/api-zod";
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

export const PutSchema = SaveWhatsappSettingsBody;

// The credentials belong to the admin's own store (req.storeId, set by requireAdmin).
router.get("/admin/settings/whatsapp", requireAdmin, async (req, res) => {
  return res.json(await getMaskedState(req.storeId!));
});

/** #615 Part E: monthly WhatsApp message counts by type for this store only (this month and last month). */
router.get("/admin/settings/whatsapp/usage", requireAdmin, async (req, res) => {
  const now = new Date();
  const thisMonthStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
  const lastMonthStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1, 1));
  const { data, error } = await (req.admin as any)
    .from("notifications")
    .select("type, status, created_at")
    .eq("store_id", req.storeId!)
    .eq("channel", "whatsapp")
    .eq("status", "sent")
    .gte("created_at", lastMonthStart.toISOString());
  if (error) {
    return res.status(500).json({ error: "usage_query_failed" });
  }
  const counts = new Map<string, { type: string; this_month: number; last_month: number }>();
  for (const row of data ?? []) {
    const type = String(row.type ?? "other");
    const entry = counts.get(type) ?? { type, this_month: 0, last_month: 0 };
    const createdAt = new Date(row.created_at);
    if (createdAt >= thisMonthStart) entry.this_month += 1;
    else if (createdAt >= lastMonthStart) entry.last_month += 1;
    counts.set(type, entry);
  }
  const rows = Array.from(counts.values()).sort((a, b) => a.type.localeCompare(b.type));
  return res.json({
    this_month_start: thisMonthStart.toISOString(),
    last_month_start: lastMonthStart.toISOString(),
    rows,
  });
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
