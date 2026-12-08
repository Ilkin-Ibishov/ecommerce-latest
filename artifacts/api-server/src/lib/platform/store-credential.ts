import { createHmac } from "node:crypto";
import { config } from "../config";

/**
 * Per-store credential for store <-> control-plane calls (design note multi-tenancy-t4-t5 §4).
 * With PLATFORM_SECRET_MASTER set, the credential is HMAC-SHA256(master, shared store id): both sides
 * recompute it, nothing is stored per store. Without it, the legacy single STORE_PLATFORM_SECRET is used.
 */
export function deriveStoreCredential(storeId: string, master: string | undefined = config.platformSecretMaster): string | null {
  if (!master || !storeId) return null;
  return createHmac("sha256", master).update(storeId).digest("hex");
}

/** Credential a store sends (or expects) for its own id. */
export function storeCredentialFor(storeId: string): string {
  return deriveStoreCredential(storeId) ?? config.storePlatformSecret ?? "";
}
