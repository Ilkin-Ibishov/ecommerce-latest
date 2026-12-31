import { getAdminSupabase } from "./supabase";
import { logger } from "./logger";
import { config } from "./config";
import { evolutionConfigured } from "./evolution-client";
import {
  decryptToken,
  encryptionConfigured,
  fromBytea,
  type Credentials,
  type Provider,
} from "./messaging-credentials-core";

/**
 * Per-store WhatsApp credentials (Evolution API v2 + legacy UltraMsg).
 * Tokens are encrypted with AES-256-GCM (MESSAGING_CREDENTIALS_KEY), decrypted
 * in memory for each send, and never returned by any route or written to a log.
 */

// One import path for every caller (and for tests that mock it): the shared core and the writes live in their own
// modules (#914).
export {
  decryptToken,
  encryptToken,
  encryptionConfigured,
  evolutionInstanceId,
  storeIdOfEvolutionInstance,
  type Credentials,
  type EvolutionStatus,
  type Provider,
} from "./messaging-credentials-core";
export {
  deleteCredentials,
  saveCredentials,
  saveEvolutionCredentials,
  updateEvolutionConnectionState,
} from "./messaging-credentials-write";

export function resolveEvolutionWebhookUrl(): string {
  if (config.evolutionWebhookUrl) return config.evolutionWebhookUrl;
  const base = config.publicApiUrl?.trim().replace(/\/+$/, "");
  return base ? `${base}/api/webhooks/evolution` : "";
}

/** Shared readiness predicate used by both GET /settings/whatsapp and POST /connect. */
export function evolutionReady(): boolean {
  return Boolean(
    evolutionConfigured() &&
      resolveEvolutionWebhookUrl() &&
      config.evolutionWebhookSecret &&
      encryptionConfigured(),
  );
}

/** Platform credentials: Evolution platform instance first, else UltraMsg env fallback, else null. */
export function platformCredentials(): Credentials | null {
  if (evolutionConfigured() && config.evolutionPlatformInstance) {
    return {
      provider: "evolution",
      instanceId: config.evolutionPlatformInstance,
      token: config.evolutionApiKey,
      source: "platform",
    };
  }
  const instanceId = config.ultramsgInstance;
  const token = config.ultramsgToken;
  return instanceId && token ? { provider: "ultramsg", instanceId, token, source: "platform" } : null;
}

/** Connected Evolution store row -> UltraMsg store row -> platform env fallback -> null. */
export async function resolveCredentials(storeId: string): Promise<Credentials | null> {
  if (evolutionConfigured()) {
    try {
      const { data: evo, error } = await (getAdminSupabase(storeId) as any)
        .from("messaging_credentials")
        .select("instance_id, token_ciphertext, token_iv, token_tag")
        .eq("store_id", storeId)
        .eq("provider", "evolution")
        .eq("status", "connected")
        .maybeSingle();
      if (error) logger.warn({ err: error, storeId }, "Failed to read Evolution credentials");
      if (evo && encryptionConfigured()) {
        const tok = decryptToken(fromBytea(evo.token_ciphertext), fromBytea(evo.token_iv), fromBytea(evo.token_tag));
        return { provider: "evolution", instanceId: evo.instance_id, token: tok || config.evolutionApiKey, source: "store" };
      }
    } catch (err) {
      logger.warn({ err, storeId }, "Per-store Evolution credentials unusable, trying next sender");
    }
  }

  try {
    const { data: um, error } = await (getAdminSupabase(storeId) as any)
      .from("messaging_credentials")
      .select("instance_id, token_ciphertext, token_iv, token_tag")
      .eq("store_id", storeId)
      .eq("provider", "ultramsg")
      .maybeSingle();
    if (error) logger.warn({ err: error, storeId }, "Failed to read UltraMsg credentials");
    if (um && encryptionConfigured()) {
      return {
        provider: "ultramsg",
        instanceId: um.instance_id,
        token: decryptToken(fromBytea(um.token_ciphertext), fromBytea(um.token_iv), fromBytea(um.token_tag)),
        source: "store",
      };
    }
  } catch (err) {
    logger.warn({ err, storeId }, "Per-store UltraMsg credentials unusable, using platform sender");
  }
  return platformCredentials();
}

export type MaskedState = {
  configured: boolean;
  provider?: Provider;
  instance_id?: string;
  token_last4?: string;
  sender_phone?: string | null;
  status?: string;
  last_checked_at?: string | null;
  updated_at?: string;
  platform_fallback: boolean;
  evolution_enabled: boolean;
};

export async function getMaskedState(storeId: string): Promise<MaskedState> {
  const evolution_enabled = evolutionReady();
  const canDecrypt = encryptionConfigured();
  const platform_fallback = Boolean(platformCredentials());
  const cols = "provider, instance_id, token_last4, sender_phone, status, last_checked_at, updated_at";

  const [{ data: evo, error: evoErr }, { data: um, error: umErr }] = await Promise.all([
    (getAdminSupabase(storeId) as any)
      .from("messaging_credentials").select(cols).eq("store_id", storeId).eq("provider", "evolution").maybeSingle(),
    (getAdminSupabase(storeId) as any)
      .from("messaging_credentials").select(cols).eq("store_id", storeId).eq("provider", "ultramsg").maybeSingle(),
  ]);
  if (evoErr) logger.warn({ err: evoErr, storeId }, "Failed to load Evolution credential state");
  if (umErr) logger.warn({ err: umErr, storeId }, "Failed to load UltraMsg credential state");

  if (evo?.status === "connected" && evolutionConfigured() && canDecrypt) {
    return { configured: true, ...evo, provider: "evolution", platform_fallback, evolution_enabled };
  }
  if (um && canDecrypt) {
    return { configured: true, ...um, provider: "ultramsg", platform_fallback, evolution_enabled };
  }
  if (evo) {
    return { configured: false, ...evo, provider: "evolution", platform_fallback, evolution_enabled };
  }
  return { configured: false, platform_fallback, evolution_enabled };
}

export async function hasEvolutionCredentials(storeId: string): Promise<boolean> {
  const { data, error } = await (getAdminSupabase(storeId) as any)
    .from("messaging_credentials").select("instance_id").eq("store_id", storeId).eq("provider", "evolution").maybeSingle();
  if (error) throw new Error(error.message);
  return Boolean(data);
}

export type UltraMsgVerdict = "ok" | "invalid" | "unreachable";

/**
 * Asks UltraMsg whether the instance is authenticated (GET /{instance}/instance/status?token=…).
 * "unreachable" = no answer (timeout, network) or a 5xx; "invalid" = answered but not authenticated.
 */
export async function verifyUltraMsg(instanceId: string, token: string): Promise<UltraMsgVerdict> {
  let res: Response;
  try {
    res = await fetch(
      `https://api.ultramsg.com/${encodeURIComponent(instanceId)}/instance/status?token=${encodeURIComponent(token)}`,
      { signal: AbortSignal.timeout(8_000) },
    );
  } catch {
    return "unreachable";
  }
  if (res.status >= 500) return "unreachable";
  if (!res.ok) return "invalid";
  const body = (await res.json().catch(() => null)) as { status?: { accountStatus?: { status?: string } } } | null;
  return body?.status?.accountStatus?.status === "authenticated" ? "ok" : "invalid";
}
