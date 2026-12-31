import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import { UUID_RE } from "./param";
import { config } from "./config";

/**
 * What the per-store WhatsApp credential reads (messaging-credentials.ts) and writes (messaging-credentials-write.ts)
 * share: the types, the Evolution instance name and the token cipher (AES-256-GCM, MESSAGING_CREDENTIALS_KEY).
 * Import these through messaging-credentials.ts, which re-exports them (#914).
 */

export type Provider = "evolution" | "ultramsg";
export type EvolutionStatus = "connecting" | "connected" | "disconnected" | "error";

export type Credentials = {
  provider: Provider;
  instanceId: string;
  token: string;
  source: "store" | "platform";
};

export const KEY_VERSION = 1;

export const evolutionInstanceId = (storeId: string): string => `store_${storeId}`;
/** The store an Evolution instance belongs to (the inverse of evolutionInstanceId); null for any other name. */
export const storeIdOfEvolutionInstance = (instanceId: string): string | null => {
  const id = instanceId.startsWith("store_") ? instanceId.slice("store_".length) : "";
  return UUID_RE.test(id) ? id : null;
};

function key(): Buffer | null {
  const raw = config.messagingCredentialsKey;
  if (!raw) return null;
  const buf = Buffer.from(raw, "base64");
  return buf.length === 32 ? buf : null;
}

export const encryptionConfigured = (): boolean => key() !== null;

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

export const fromBytea = (v: unknown): Buffer =>
  Buffer.isBuffer(v) ? v : Buffer.from(String(v).replace(/^\\x/, ""), "hex");
export const toBytea = (b: Buffer): string => `\\x${b.toString("hex")}`;
