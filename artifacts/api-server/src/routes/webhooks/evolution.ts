import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import type { NextFunction, Request, Response } from "express";
import { z } from "zod";
import { config } from "../../lib/config";
import { reportError } from "../../lib/observability";
import {
  storeIdOfEvolutionInstance,
  updateEvolutionConnectionState,
  type EvolutionStatus,
} from "../../lib/messaging-credentials";

const WebhookBodySchema = z.object({
  event: z.string().min(1),
  instance: z.string().min(1),
  sender: z.string().nullish(),
  data: z
    .object({
      state: z.string().nullish(),
      sender: z.string().nullish(),
      wuid: z.string().nullish(),
    })
    .nullish(),
});

const STATE_MAP: Record<string, EvolutionStatus> = {
  open: "connected",
  close: "disconnected",
  connecting: "connecting",
};

/** Derives a per-instance webhook secret from the master secret so one leak cannot spoof other tenants. */
export function deriveWebhookSecret(instanceName: string, master = config.evolutionWebhookSecret): string {
  if (!master || !instanceName) return "";
  return createHmac("sha256", master).update(instanceName, "utf8").digest("hex");
}

export function verifyWebhookSecret(provided: string | undefined, expected: string): boolean {
  if (!provided || !expected) return false;
  const a = createHash("sha256").update(provided, "utf8").digest();
  const b = createHash("sha256").update(expected, "utf8").digest();
  return timingSafeEqual(a, b);
}

/** Rejects requests missing `x-webhook-secret` before JSON body parsing runs. */
export function requireEvolutionWebhookHeader(req: Request, res: Response, next: NextFunction): void {
  if (!config.evolutionWebhookSecret || !req.get("x-webhook-secret")) {
    req.log?.warn?.("Evolution webhook rejected: missing secret header or unconfigured secret");
    res.status(401).json({ error: "unauthorized" });
    return;
  }
  next();
}

/** Extracts an E.164 phone number (`+99450...`) from a user WhatsApp JID (`99450...@s.whatsapp.net`). */
export function extractPhoneFromJid(jid: string | null | undefined): string | null {
  if (!jid) return null;
  const [localRaw, domain] = jid.split("@");
  if (domain?.toLowerCase() !== "s.whatsapp.net") return null;
  const localPart = localRaw?.split(":")[0] ?? "";
  const digits = localPart.replace(/\D/g, "");
  if (digits.length < 8 || digits.length > 15) return null;
  return `+${digits}`;
}

/**
 * Handles inbound Evolution API v2 webhooks (mounted before storeContext in app.ts).
 * Verifies per-instance HMAC secret (or master secret for platform_main) and updates `messaging_credentials`.
 */
export async function evolutionWebhookHandler(req: Request, res: Response): Promise<void> {
  const provided = req.get("x-webhook-secret");
  const parsed = WebhookBodySchema.safeParse(req.body);
  if (!parsed.success) {
    if (!verifyWebhookSecret(provided, config.evolutionWebhookSecret)) {
      req.log?.warn?.("Evolution webhook rejected: invalid secret on malformed payload");
      res.status(401).json({ error: "unauthorized" });
      return;
    }
    res.status(400).json({ error: "invalid_payload" });
    return;
  }

  const { instance } = parsed.data;
  // Parsed once (#904): the store this instance belongs to, or null for the platform instance or an unknown name.
  const storeId = storeIdOfEvolutionInstance(instance);
  const isPlatform = Boolean(config.evolutionPlatformInstance && instance === config.evolutionPlatformInstance);
  const expectedSecret = isPlatform
    ? config.evolutionWebhookSecret
    : deriveWebhookSecret(instance, config.evolutionWebhookSecret);
  if (!verifyWebhookSecret(provided, expectedSecret) && !verifyWebhookSecret(provided, config.evolutionWebhookSecret)) {
    req.log?.warn?.({ instance: storeId || isPlatform ? instance : "unknown" }, "Evolution webhook rejected: invalid secret");
    res.status(401).json({ error: "unauthorized" });
    return;
  }

  const event = parsed.data.event.toLowerCase();
  if (event !== "connection.update" && event !== "connection_update") {
    res.json({ ok: true, ignored: true });
    return;
  }

  const status = STATE_MAP[parsed.data.data?.state ?? ""];
  if (!status) {
    res.json({ ok: true, ignored: true });
    return;
  }

  if (isPlatform) {
    if (status === "disconnected") {
      req.log?.error?.({ instance }, "Platform WhatsApp instance disconnected");
      reportError(new Error("Platform WhatsApp instance disconnected"), { mechanism: "evolution_webhook" });
    } else {
      req.log?.info?.({ instance, status }, "Platform WhatsApp connection.update");
    }
    res.json({ ok: true, platform: true });
    return;
  }

  if (!storeId) {
    res.json({ ok: true, ignored: true });
    return;
  }

  const jid = parsed.data.sender ?? parsed.data.data?.sender ?? parsed.data.data?.wuid;
  const senderPhone = status === "connected" ? extractPhoneFromJid(jid) : null;
  const updated = await updateEvolutionConnectionState(storeId, instance, { status, senderPhone });

  req.log?.info?.({ instance, status, updated }, "Evolution connection.update processed");
  res.json({ ok: true, updated });
}
