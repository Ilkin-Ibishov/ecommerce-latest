import { Router, type Request } from "express";
import { SaveWhatsappSettingsBody } from "@workspace/api-zod";
import { requireAdmin } from "../../middlewares/requireAdmin";
import { writeAudit } from "../../lib/audit";
import { sendWhatsAppTestMessage } from "../../lib/whatsapp";
import { whatsappUsage } from "../../lib/whatsapp-usage";
import { config } from "../../lib/config";
import {
  createOrConnectInstance,
  evolutionConfigured,
  logoutAndDeleteInstance,
} from "../../lib/evolution-client";
import {
  deleteCredentials,
  encryptionConfigured,
  evolutionInstanceId,
  getMaskedState,
  saveCredentials,
  saveEvolutionCredentials,
  verifyUltraMsg,
} from "../../lib/messaging-credentials";

const router = Router();

export const PutSchema = SaveWhatsappSettingsBody;

function buildEvolutionWebhookUrl(req: Request): string {
  const base = config.publicApiUrl?.trim().replace(/\/+$/, "");
  if (base) return `${base}/api/webhooks/evolution`;
  const domain = config.platformDomain?.trim();
  if (domain) return `https://${domain}/api/webhooks/evolution`;
  const host = req.get("host");
  return host ? `${req.protocol}://${host}/api/webhooks/evolution` : "";
}

// The credentials belong to the admin's own store (req.storeId, set by requireAdmin).
router.get("/admin/settings/whatsapp", requireAdmin, async (req, res): Promise<void> => {
  res.json(await getMaskedState(req.storeId!));
  return;
});

/** #615 Part E: monthly WhatsApp message counts by kind for this store only (this month and last month, Baku time). */
router.get("/admin/settings/whatsapp/usage", requireAdmin, async (req, res): Promise<void> => {
  try {
    res.json(await whatsappUsage(req.admin!, req.storeId!, new Date()));
    return;
  } catch {
    res.status(500).json({ error: "usage_query_failed" });
    return;
  }
});

router.post("/admin/settings/whatsapp/connect", requireAdmin, async (req, res): Promise<void> => {
  if (!evolutionConfigured()) {
    res.status(503).json({ error: "evolution_not_configured" });
    return;
  }
  if (!encryptionConfigured()) {
    res.status(503).json({ error: "messaging_key_not_configured" });
    return;
  }
  const storeId = req.storeId!;
  const instanceName = evolutionInstanceId(storeId);
  const webhookUrl = buildEvolutionWebhookUrl(req);

  let result;
  try {
    result = await createOrConnectInstance(instanceName, webhookUrl, config.evolutionWebhookSecret);
  } catch (err) {
    req.log.error({ err, storeId }, "Evolution connect failed");
    res.status(502).json({ error: "evolution_unavailable" });
    return;
  }

  const status = result.state === "open" ? "connected" : "connecting";
  await saveEvolutionCredentials(storeId, {
    token: result.token,
    status,
    updatedBy: req.user!.id,
  });

  writeAudit({
    admin: req.admin!,
    req,
    actorId: req.user!.id,
    action: "connect_whatsapp_evolution",
    entityType: "messaging_credentials",
    details: { instance_id: instanceName, status },
  });

  res.json({ status, qr_base64: result.qrBase64 });
  return;
});

router.put("/admin/settings/whatsapp", requireAdmin, async (req, res): Promise<void> => {
  const parsed = PutSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "invalid_input" });
    return;
  }
  if (!encryptionConfigured()) {
    res.status(503).json({ error: "messaging_key_not_configured" });
    return;
  }
  const { instance_id, token, sender_phone } = parsed.data;
  if (!(await verifyUltraMsg(instance_id, token))) {
    res.status(422).json({ error: "whatsapp_credentials_invalid" });
    return;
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
  res.json(await getMaskedState(req.storeId!));
  return;
});

router.delete("/admin/settings/whatsapp", requireAdmin, async (req, res): Promise<void> => {
  const storeId = req.storeId!;
  const current = await getMaskedState(storeId);
  if (current.provider === "evolution" && evolutionConfigured()) {
    try {
      await logoutAndDeleteInstance(evolutionInstanceId(storeId));
    } catch (err) {
      req.log.warn({ err, storeId }, "Evolution instance delete failed during disconnect");
    }
  }
  await deleteCredentials(storeId);
  writeAudit({
    admin: req.admin!, req, actorId: req.user!.id, action: "remove_whatsapp_credentials",
    entityType: "messaging_credentials",
  });
  res.json({ success: true });
  return;
});

// Sends only to the caller's own verified phone: no phone in the body.
router.post("/admin/settings/whatsapp/test", requireAdmin, async (req, res): Promise<void> => {
  const { data } = await (req.admin as any).from("users").select("phone").eq("id", req.user!.id).maybeSingle();
  if (!data?.phone) {
    res.status(400).json({ error: "no_verified_phone" });
    return;
  }
  res.json(await sendWhatsAppTestMessage(req.storeId!, data.phone));
  return;
});

export default router;
