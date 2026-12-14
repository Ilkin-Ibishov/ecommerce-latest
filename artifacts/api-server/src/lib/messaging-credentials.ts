import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import { getAdminSupabase } from "./supabase";
import { logger } from "./logger";
import { config } from "./config";

/**
 * Per-store WhatsApp (UltraMsg) credentials. Design note per-store-auth-whatsapp.md §D.
 * The token is encrypted here (AES-256-GCM, key from MESSAGING_CREDENTIALS_KEY), decrypted
 * in memory for each send, and never returned by any route or written to a log.
 */

export type Credentials = { instanceId: string; token: string; source: "store" | "platform" };

const KEY_VERSION = 1;

function key(): Buffer | null {
  const raw = config.messagingCredentialsKey;
  if (!raw) return null;
  const buf = Buffer.from(raw, "base64");
  return buf.length === 32 ? buf : null;
}

export function encryptionConfigured(): boolean {
  return key() !== null;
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

/** Postgres bytea arrives from PostgREST as a `\x…` hex string. */
const fromBytea = (v: unknown): Buffer =>
  Buffer.isBuffer(v) ? v : Buffer.from(String(v).replace(/^\\x/, ""), "hex");
const toBytea = (b: Buffer): string => `\\x${b.toString("hex")}`;

/** Platform UltraMsg credentials from env, or null when unset. */
export function platformCredentials(): Credentials | null {
  const instanceId = config.ultramsgInstance;
  const token = config.ultramsgToken;
  return instanceId && token ? { instanceId, token, source: "platform" } : null;
}

/** Store row first, then platform env (legacy fallback), else null. Read on every send; no cache. */
export async function resolveCredentials(storeId: string): Promise<Credentials | null> {
  try {
    const { data } = await (getAdminSupabase() as any)
      .from("messaging_credentials")
      .select("instance_id, token_ciphertext, token_iv, token_tag")
      .eq("store_id", storeId)
      .eq("provider", "ultramsg")
      .maybeSingle();
    if (data && key()) {
      return {
        instanceId: data.instance_id,
        token: decryptToken(fromBytea(data.token_ciphertext), fromBytea(data.token_iv), fromBytea(data.token_tag)),
        source: "store",
      };
    }
  } catch (err) {
    // A broken row or key must not stop messages: log it and fall through to the platform sender.
    logger.warn({ err }, "Per-store messaging credentials unusable, using platform sender");
  }
  return platformCredentials();
}

export type MaskedState = {
  configured: boolean;
  instance_id?: string;
  token_last4?: string;
  sender_phone?: string | null;
  status?: string;
  last_checked_at?: string | null;
  updated_at?: string;
  platform_fallback: boolean;
};

export async function getMaskedState(storeId: string): Promise<MaskedState> {
  const platform_fallback = Boolean(config.ultramsgInstance && config.ultramsgToken);
  const { data } = await (getAdminSupabase() as any)
    .from("messaging_credentials")
    .select("instance_id, token_last4, sender_phone, status, last_checked_at, updated_at")
    .eq("store_id", storeId)
    .eq("provider", "ultramsg")
    .maybeSingle();
  if (!data) return { configured: false, platform_fallback };
  return { configured: true, ...data, platform_fallback };
}

export async function saveCredentials(
  storeId: string,
  input: { instanceId: string; token: string; senderPhone?: string | null; updatedBy: string },
): Promise<void> {
  const { ciphertext, iv, tag } = encryptToken(input.token);
  const { error } = await (getAdminSupabase() as any).from("messaging_credentials").upsert(
    {
      store_id: storeId,
      provider: "ultramsg",
      instance_id: input.instanceId,
      token_ciphertext: toBytea(ciphertext),
      token_iv: toBytea(iv),
      token_tag: toBytea(tag),
      key_version: KEY_VERSION,
      token_last4: input.token.slice(-4),
      sender_phone: input.senderPhone ?? null,
      status: "connected",
      last_checked_at: new Date().toISOString(),
      updated_by: input.updatedBy,
      updated_at: new Date().toISOString(),
    },
    { onConflict: "store_id,provider" },
  );
  if (error) throw new Error(error.message);
}

export async function deleteCredentials(storeId: string): Promise<void> {
  const { error } = await (getAdminSupabase() as any)
    .from("messaging_credentials").delete().eq("store_id", storeId).eq("provider", "ultramsg");
  if (error) throw new Error(error.message);
}

/** Asks UltraMsg whether the instance is authenticated (GET /{instance}/instance/status?token=…). */
export async function verifyUltraMsg(instanceId: string, token: string): Promise<boolean> {
  try {
    const res = await fetch(
      `https://api.ultramsg.com/${encodeURIComponent(instanceId)}/instance/status?token=${encodeURIComponent(token)}`,
    );
    if (!res.ok) return false;
    const body = (await res.json()) as { status?: { accountStatus?: { status?: string } } };
    return body?.status?.accountStatus?.status === "authenticated";
  } catch {
    return false;
  }
}
