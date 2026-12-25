import { timingSafeEqual } from "node:crypto";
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
  sender: z.string().optional(),
  data: z
    .object({
      state: z.string().optional(),
      sender: z.string().optional(),
      wuid: z.string().optional(),
    })
    .optional(),
});

const STATE_MAP: Record<string, EvolutionStatus> = {
  open: "connected",
  close: "disconnected",
  connecting: "connecting",
};

export function verifyWebhookSecret(provided: string | undefined, expected: string): boolean {
  if (!provided || !expected) return false;
  const a = Buffer.from(provided, "utf8");
  const b = Buffer.from(expected, "utf8");
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

/** Extracts an E.164 phone number (`+99450...`) from a WhatsApp JID (`99450...@s.whatsapp.net`). */
export function extractPhoneFromJid(jid: string | undefined): string | null {
  if (!jid) return null;
  const localPart = jid.split("@")[0]?.split(":")[0] ?? "";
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
