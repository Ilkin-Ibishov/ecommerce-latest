/**
 * A store's own domain (design note s15-plans-and-trial §7, custom-domains, #415): one apex per store, plus
 * www, both Cloudflare custom hostnames. The apex is the primary host; when the owner's DNS cannot point the apex
 * at us, www becomes primary through a second verified row `www.<apex>` (the companion) and the owner's registrar
 * forwards the apex to www. The storefront sends the other half of the pair to whichever is primary. The row in store_domains is the apex; it has a verify_token, while the
 * platform subdomain row has none. Platform data: every query names the store id.
 */
import { getAdminSupabase } from "../supabase";
import { PLATFORM_SCOPE } from "../service-scope";
import { config } from "../config";
import { clearStoreOriginCache } from "../store-origins";
import { invalidateStoreHostCache } from "../store-host-cache";
import { removeCustomHostname } from "./own-domain-cloudflare";

// store_domains has no store write guard; a platform client is enough (#367).
const db = () => getAdminSupabase(PLATFORM_SCOPE);

export interface OwnDomainRow {
  id: string;
  store_id: string;
  hostname: string;
  is_primary: boolean;
  verified_at: string | null;
  verify_token: string | null;
  /** The `www.<apex>` row that makes www the primary host, when there is one (#415 www fallback). */
  companion?: { id: string; is_primary: boolean } | null;
}

export class OwnDomainError extends Error {
  constructor(message: string, readonly code?: string) {
    super(message);
    this.name = "OwnDomainError";
  }
}

const COLUMNS = "id, store_id, hostname, is_primary, verified_at, verify_token";
export const wwwOf = (apex: string): string => `www.${apex}`;

/** "www.gulnar.az" and "gulnar.az" both mean the apex "gulnar.az". */
export const apexOf = (host: string): string => host.replace(/^www\./, "");

/** An own-domain apex never starts with www (apexOf); a row that does is the www companion of one. */
const isCompanion = (r: { hostname: string }): boolean => r.hostname.toLowerCase().startsWith("www.");

export async function findOwnDomain(storeId: string): Promise<OwnDomainRow | null> {
  const { data, error } = await db()
    .from("store_domains")
    .select(COLUMNS)
    .eq("store_id", storeId)
    .not("verify_token", "is", null)
    .order("created_at", { ascending: true })
    .order("id", { ascending: true });
  if (error) throw new OwnDomainError(`own domain read failed: ${error.message}`, error.code);
  const rows = (data ?? []) as OwnDomainRow[];
  const own = rows.find((r) => !isCompanion(r));
  if (!own) return null;
  const c = rows.find((r) => r.hostname.toLowerCase() === wwwOf(own.hostname));
  return { ...own, companion: c ? { id: c.id, is_primary: c.is_primary } : null };
}

export async function insertOwnDomain(storeId: string, hostname: string, token: string): Promise<OwnDomainRow> {
  const { data, error } = await db()
    .from("store_domains")
    .insert({ store_id: storeId, hostname, is_primary: false, verified_at: null, verify_token: token })
    .select(COLUMNS)
    .single();
  if (error) throw new OwnDomainError(`own domain insert failed: ${error.message}`, error.code);
  return data as OwnDomainRow;
}

export async function markTxtVerified(row: OwnDomainRow, now: Date): Promise<void> {
  const { error } = await db()
    .from("store_domains")
    .update({ verified_at: now.toISOString() })
    .eq("id", row.id)
    .eq("store_id", row.store_id);
  if (error) throw new OwnDomainError(`own domain verify failed: ${error.message}`, error.code);
  clearStoreOriginCache();
  invalidateStoreHostCache(row.store_id);
}

/** Makes `domainId` the store's primary host. The old primary is cleared first (one primary per store). */
async function setPrimary(storeId: string, domainId: string): Promise<void> {
  const { error: clearErr } = await db()
    .from("store_domains")
    .update({ is_primary: false })
    .eq("store_id", storeId)
    .eq("is_primary", true);
  if (clearErr) throw new OwnDomainError(`primary clear failed: ${clearErr.message}`, clearErr.code);
  const { error } = await db().from("store_domains").update({ is_primary: true }).eq("id", domainId).eq("store_id", storeId);
  if (error) throw new OwnDomainError(`primary set failed: ${error.message}`, error.code);
  clearStoreOriginCache();
  invalidateStoreHostCache(storeId);
}

/** Makes the apex primary; a www companion from an earlier www fallback is no longer needed and goes. */
export async function makeOwnDomainPrimary(row: OwnDomainRow): Promise<void> {
  if (!row.is_primary) await setPrimary(row.store_id, row.id);
  if (row.companion) await deleteCompanion(row);
}

/** www fallback: a verified `www.<apex>` row becomes the primary host (the apex stays verified, not primary). */
export async function makeWwwPrimary(row: OwnDomainRow, now: Date): Promise<void> {
  let id = row.companion?.id ?? null;
  if (!id) {
    const { data, error } = await db()
      .from("store_domains")
      .insert({ store_id: row.store_id, hostname: wwwOf(row.hostname), is_primary: false, verified_at: now.toISOString(), verify_token: row.verify_token })
      .select("id")
      .single();
    if (error) throw new OwnDomainError(`www companion insert failed: ${error.message}`, error.code);
    id = (data as { id: string }).id;
  }
  if (!row.companion?.is_primary) await setPrimary(row.store_id, id);
}

async function deleteCompanion(row: OwnDomainRow): Promise<void> {
  if (!row.companion) return;
  const { error } = await db().from("store_domains").delete().eq("id", row.companion.id).eq("store_id", row.store_id);
  if (error) throw new OwnDomainError(`www companion delete failed: ${error.message}`, error.code);
  clearStoreOriginCache();
  invalidateStoreHostCache(row.store_id);
}

/** The platform subdomain row (no verify token), which becomes primary again when the own domain goes. */
async function subdomainRowId(storeId: string): Promise<string | null> {
  const { data, error } = await db()
    .from("store_domains")
    .select("id")
    .eq("store_id", storeId)
    .is("verify_token", null)
    .order("created_at", { ascending: true })
    .limit(1);
  if (error) throw new OwnDomainError(`subdomain read failed: ${error.message}`, error.code);
  return (data?.[0]?.id as string | undefined) ?? null;
}

/**
 * Takes the own domain off Cloudflare (apex and www), makes the subdomain primary again and deletes the row.
 * Returns false when Cloudflare refused the removal; the row then stays so the next try can finish it.
 */
export async function removeOwnDomain(row: OwnDomainRow): Promise<boolean> {
  const cfg = config.cloudflareSaas;
  if (cfg) {
    const [apexGone, wwwGone] = await Promise.all([
      removeCustomHostname(cfg, row.hostname),
      removeCustomHostname(cfg, wwwOf(row.hostname)),
    ]);
    if (!apexGone || !wwwGone) return false;
  }
  if (row.is_primary || row.companion?.is_primary) {
    const sub = await subdomainRowId(row.store_id);
    if (sub) await setPrimary(row.store_id, sub);
  }
  await deleteCompanion(row);
  const { error } = await db().from("store_domains").delete().eq("id", row.id).eq("store_id", row.store_id);
  if (error) throw new OwnDomainError(`own domain delete failed: ${error.message}`, error.code);
  clearStoreOriginCache();
  invalidateStoreHostCache(row.store_id);
  return true;
}

/** Deletes a row that never reached hosting or became primary (a second add that lost a race). */
export async function deleteOwnDomainRow(row: OwnDomainRow): Promise<void> {
  const { error } = await db().from("store_domains").delete().eq("id", row.id).eq("store_id", row.store_id);
  if (error) throw new OwnDomainError(`own domain delete failed: ${error.message}`, error.code);
}

/** Every store that has an own domain, for the daily expiry job. */
export async function listOwnDomains(): Promise<OwnDomainRow[]> {
  const { data, error } = await db().from("store_domains").select(COLUMNS).not("verify_token", "is", null);
  if (error) throw new OwnDomainError(`own domains list failed: ${error.message}`, error.code);
  const rows = (data ?? []) as OwnDomainRow[];
  return rows.filter((r) => !isCompanion(r)).map((own) => {
    const c = rows.find((r) => r.store_id === own.store_id && r.hostname.toLowerCase() === wwwOf(own.hostname));
    return { ...own, companion: c ? { id: c.id, is_primary: c.is_primary } : null };
  });
}
