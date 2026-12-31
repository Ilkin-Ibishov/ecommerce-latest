import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import { getAdminSupabase } from "./supabase";
import { UUID_RE } from "./param";
import { logger } from "./logger";
import { config } from "./config";
import { evolutionConfigured } from "./evolution-client";

/**
 * Per-store WhatsApp credentials (Evolution API v2 + legacy UltraMsg).
 * Tokens are encrypted with AES-256-GCM (MESSAGING_CREDENTIALS_KEY), decrypted
 * in memory for each send, and never returned by any route or written to a log.
 */

export type Provider = "evolution" | "ultramsg";
export type EvolutionStatus = "connecting" | "connected" | "disconnected" | "error";

export type Credentials = {
  provider: Provider;
  instanceId: string;
  token: string;
  source: "store" | "platform";
};

const KEY_VERSION = 1;

export const evolutionInstanceId = (storeId: string): string => `store_${storeId}`;
/** The store an Evolution instance belongs to (the inverse of evolutionInstanceId); null for any other name. */
export const storeIdOfEvolutionInstance = (instanceId: string): string | null => {
  const id = instanceId.startsWith("store_") ? instanceId.slice("store_".length) : "";
  return UUID_RE.test(id) ? id : null;
};

export function resolveEvolutionWebhookUrl(): string {
  if (config.evolutionWebhookUrl) return config.evolutionWebhookUrl;
  const base = config.publicApiUrl?.trim().replace(/\/+$/, "");
  return base ? `${base}/api/webhooks/evolution` : "";
}

function key(): Buffer | null {
  const raw = config.messagingCredentialsKey;
  if (!raw) return null;
  const buf = Buffer.from(raw, "base64");
  return buf.length === 32 ? buf : null;
}

export const encryptionConfigured = (): boolean => key() !== null;

/** Shared readiness predicate used by both GET /settings/whatsapp and POST /connect. */
export function evolutionReady(): boolean {
  return Boolean(
    evolutionConfigured() &&
      resolveEvolutionWebhookUrl() &&
      config.evolutionWebhookSecret &&
      encryptionConfigured(),
  );
}

export function encryptToken(token: string): { ciphertext: Buffer; iv: Buffer; tag: Buffer } {
  const k = key();
  if (!k) throw new Error("MESSAGING_CREDENTIALS_KEY is not set (32 random bytes, base64)");
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", k, iv);
  const ciphertext = Buffer.concat([cipher.update(token, "utf8"), cipher.final()]);
  return { ciphertext, iv, tag: cipher.getAuthTag() };
}

export function decryptToken(ciphertext: Buffer, iv: Buffer, tag: Buffer): string {
  const k = key();
  if (!k) throw new Error("MESSAGING_CREDENTIALS_KEY is not set");
  const d = createDecipheriv("aes-256-gcm", k, iv);
  d.setAuthTag(tag);
  return Buffer.concat([d.update(ciphertext), d.final()]).toString("utf8");
}

const fromBytea = (v: unknown): Buffer =>
  Buffer.isBuffer(v) ? v : Buffer.from(String(v).replace(/^\\x/, ""), "hex");
const toBytea = (b: Buffer): string => `\\x${b.toString("hex")}`;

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
      if (evo && key()) {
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
    if (um && key()) {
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

export async function saveCredentials(
  storeId: string,
  input: { instanceId: string; token: string; senderPhone?: string | null; updatedBy: string },
): Promise<void> {
  const { ciphertext, iv, tag } = encryptToken(input.token);
  const now = new Date().toISOString();
  const { error } = await (getAdminSupabase(storeId) as any).from("messaging_credentials").upsert(
    {
      store_id: storeId, provider: "ultramsg", instance_id: input.instanceId,
      token_ciphertext: toBytea(ciphertext), token_iv: toBytea(iv), token_tag: toBytea(tag),
      key_version: KEY_VERSION, token_last4: input.token.slice(-4),
      sender_phone: input.senderPhone ?? null, status: "connected",
      last_checked_at: now, updated_by: input.updatedBy, updated_at: now,
    },
    { onConflict: "store_id,provider" },
  );
  if (error) throw new Error(error.message);
}

export async function saveEvolutionCredentials(
  storeId: string,
  input: { token: string; status: EvolutionStatus; senderPhone?: string | null; updatedBy: string },
): Promise<void> {
  const now = new Date().toISOString();
  const db = getAdminSupabase(storeId) as any;

  if (!input.token) {
    let q = db.from("messaging_credentials")
      .update({
        status: input.status,
        ...(input.status === "connecting" ? { sender_phone: input.senderPhone ?? null } : {}),
        last_checked_at: now, updated_by: input.updatedBy, updated_at: now,
      })
      .eq("store_id", storeId).eq("provider", "evolution");
    // Do not regress an already-connected instance back to connecting on a race.
    if (input.status === "connecting") q = q.neq("status", "connected");
    const { data, error } = await q.select("store_id").maybeSingle();
    if (error) throw new Error(error.message);
    if (data) return;
    if (input.status === "connecting") {
      const { data: current, error: curErr } = await db
        .from("messaging_credentials").select("status").eq("store_id", storeId).eq("provider", "evolution").maybeSingle();
      if (curErr) throw new Error(curErr.message);
      if (current?.status === "connected") return;
    }
    throw new Error("evolution_token_missing");
  }

  const { ciphertext, iv, tag } = encryptToken(input.token);
  const { error } = await db.from("messaging_credentials").upsert(
    {
      store_id: storeId, provider: "evolution", instance_id: evolutionInstanceId(storeId),
      token_ciphertext: toBytea(ciphertext), token_iv: toBytea(iv), token_tag: toBytea(tag),
      key_version: KEY_VERSION, token_last4: input.token.slice(-4),
      sender_phone: input.senderPhone ?? null, status: input.status,
      last_checked_at: now, updated_by: input.updatedBy, updated_at: now,
    },
    { onConflict: "store_id,provider" },
  );
  if (error) throw new Error(error.message);
}

/** `storeId` is storeIdOfEvolutionInstance(instanceId), parsed once by the webhook (#904). */
export async function updateEvolutionConnectionState(
  storeId: string,
  instanceId: string,
  update: { status: EvolutionStatus; senderPhone?: string | null },
): Promise<boolean> {
  const now = new Date().toISOString();
  let query = (getAdminSupabase(storeId) as any)
    .from("messaging_credentials")
    .update({
      status: update.status, last_checked_at: now, updated_at: now,
      ...(update.senderPhone ? { sender_phone: update.senderPhone } : {}),
    })
    .eq("store_id", storeId).eq("provider", "evolution").eq("instance_id", instanceId);
  if (update.status === "connecting") {
    query = query.neq("status", "connected");
  }
  const { data, error } = await query.select("store_id").maybeSingle();
  if (error) throw new Error(error.message);
  return Boolean(data);
}

export async function deleteCredentials(storeId: string, provider?: Provider): Promise<void> {
  let query = (getAdminSupabase(storeId) as any)
    .from("messaging_credentials").delete().eq("store_id", storeId);
  if (provider) query = query.eq("provider", provider);
  const { error } = await query;
  if (error) throw new Error(error.message);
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
