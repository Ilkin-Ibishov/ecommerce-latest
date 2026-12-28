import { Router } from "express";
import { SaveWhatsappSettingsBody } from "@workspace/api-zod";
import { requireAdmin } from "../../middlewares/requireAdmin";
import { whatsappConnectRateLimit } from "../../middlewares/rateLimits";
import { writeAudit } from "../../lib/audit";
import { sendWhatsAppTestMessage } from "../../lib/whatsapp";
import { whatsappUsage } from "../../lib/whatsapp-usage";
import { config } from "../../lib/config";
import { deriveWebhookSecret } from "../webhooks/evolution";
import {
  createOrConnectInstance,
  evolutionConfigured,
  logoutAndDeleteInstance,
} from "../../lib/evolution-client";
import {
  deleteCredentials,
  encryptionConfigured,
  evolutionInstanceId,
  evolutionReady,
  getMaskedState,
  hasEvolutionCredentials,
  resolveEvolutionWebhookUrl,
  saveCredentials,
  saveEvolutionCredentials,
  verifyUltraMsg,
} from "../../lib/messaging-credentials";

const router = Router();
export const PutSchema = SaveWhatsappSettingsBody;

const noStore = (res: import("express").Response): void => {
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("Pragma", "no-cache");
};

// The credentials belong to the admin's own store (req.storeId, set by requireAdmin).
router.get("/admin/settings/whatsapp", requireAdmin, async (req, res): Promise<void> => {
  noStore(res);
  res.json(await getMaskedState(req.storeId!));
});

/** #615 Part E: monthly WhatsApp message counts by kind for this store only (this month and last month, Baku time). */
router.get("/admin/settings/whatsapp/usage", requireAdmin, async (req, res): Promise<void> => {
  try {
    res.json(await whatsappUsage(req.admin!, req.storeId!, new Date()));
  } catch {
    res.status(500).json({ error: "usage_query_failed" });
  }
});

router.post("/admin/settings/whatsapp/connect", requireAdmin, whatsappConnectRateLimit, async (req, res): Promise<void> => {
  noStore(res);
  if (!encryptionConfigured()) {
    res.status(503).json({ error: "messaging_key_not_configured" });
    return;
  }
  const webhookUrl = resolveEvolutionWebhookUrl();
  if (!evolutionReady() || !webhookUrl) {
    res.status(503).json({ error: "evolution_not_configured" });
    return;
  }

  const storeId = req.storeId!;
  const instanceName = evolutionInstanceId(storeId);
  const webhookSecret = deriveWebhookSecret(instanceName, config.evolutionWebhookSecret);

  let result;
  try {
    result = await createOrConnectInstance(instanceName, webhookUrl, webhookSecret);
  } catch (err) {
    req.log.error({ err, storeId }, "Evolution connect failed");
    res.status(502).json({ error: "evolution_unavailable" });
    return;
  }

  const status = result.state === "open" ? "connected" : "connecting";
  try {
    await saveEvolutionCredentials(storeId, { token: result.token, status, updatedBy: req.user!.id });
  } catch (err) {
    req.log.error({ err, storeId, instanceName }, "Failed to save Evolution credentials after connect");
    res.status(502).json({ error: "evolution_unavailable" });
    return;
  }

  writeAudit({
    admin: req.admin!,
    req,
    actorId: req.user!.id,
    action: "connect_whatsapp_evolution",
    entityType: "messaging_credentials",
    details: { instance_id: instanceName, status },
  });
  res.json({ status, qr_base64: result.qrBase64 });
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
  const verdict = await verifyUltraMsg(instance_id, token);
  if (verdict === "unreachable") {
    res.status(503).json({ error: "messaging_provider_unreachable" });
    return;
  }
  if (verdict === "invalid") {
    res.status(422).json({ error: "whatsapp_credentials_invalid" });
    return;
  }
  await saveCredentials(req.storeId!, {
    instanceId: instance_id,
    token,
    senderPhone: sender_phone,
    updatedBy: req.user!.id,
  });
  writeAudit({
    admin: req.admin!, req, actorId: req.user!.id, action: "set_whatsapp_credentials",
    entityType: "messaging_credentials", details: { instance_id, token_last4: token.slice(-4) },
  });
  res.json(await getMaskedState(req.storeId!));
});

router.delete("/admin/settings/whatsapp", requireAdmin, async (req, res): Promise<void> => {
  const storeId = req.storeId!;
  const current = await getMaskedState(storeId);
  const evoExists = current.provider === "evolution" || (await hasEvolutionCredentials(storeId));
  if (evoExists && evolutionConfigured()) {
    try {
      await logoutAndDeleteInstance(evolutionInstanceId(storeId));
    } catch (err) {
      req.log.error({ err, storeId }, "Evolution instance delete failed during disconnect");
      res.status(502).json({ error: "evolution_unavailable" });
      return;
    }
  }
  await deleteCredentials(storeId, evoExists && current.provider !== "ultramsg" ? "evolution" : current.provider);
  if (evoExists && current.provider === "ultramsg") {
    await deleteCredentials(storeId, "evolution");
  }
  writeAudit({
    admin: req.admin!, req, actorId: req.user!.id, action: "remove_whatsapp_credentials",
    entityType: "messaging_credentials",
    details: { provider: current.provider ?? null, instance_id: current.instance_id ?? null },
  });
  res.json({ success: true });
});

// Sends only to the caller's own verified phone: no phone in the body.
router.post("/admin/settings/whatsapp/test", requireAdmin, async (req, res): Promise<void> => {
  const { data } = await (req.admin as any).from("users").select("phone").eq("id", req.user!.id).maybeSingle();
  if (!data?.phone) {
    res.status(400).json({ error: "no_verified_phone" });
    return;
  }
  res.json(await sendWhatsAppTestMessage(req.storeId!, data.phone));
});

export default router;
