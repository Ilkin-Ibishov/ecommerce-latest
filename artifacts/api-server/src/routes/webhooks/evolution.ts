import { createHash, timingSafeEqual } from "node:crypto";
import type { Request, Response } from "express";
import { z } from "zod";
import { config } from "../../lib/config";
import {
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

export function verifyWebhookSecret(provided: string | undefined, expected: string): boolean {
  if (!provided || !expected) return false;
  const a = createHash("sha256").update(provided, "utf8").digest();
  const b = createHash("sha256").update(expected, "utf8").digest();
  return timingSafeEqual(a, b);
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
 * Authenticates via `x-webhook-secret` and maps `connection.update` states to `messaging_credentials`.
 */
export async function evolutionWebhookHandler(req: Request, res: Response): Promise<void> {
  if (!verifyWebhookSecret(req.get("x-webhook-secret"), config.evolutionWebhookSecret)) {
    res.status(401).json({ error: "unauthorized" });
    return;
  }

  const parsed = WebhookBodySchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "invalid_payload" });
    return;
  }

  if (!parsed.data.instance.startsWith("store_")) {
    res.json({ ok: true, ignored: true });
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

  const jid = parsed.data.sender ?? parsed.data.data?.sender ?? parsed.data.data?.wuid;
  const senderPhone = status === "connected" ? extractPhoneFromJid(jid) : null;
  const updated = await updateEvolutionConnectionState(parsed.data.instance, { status, senderPhone });

  req.log?.info?.({ instance: parsed.data.instance, status, updated }, "Evolution connection.update processed");
  res.json({ ok: true, updated });
  return;
}
