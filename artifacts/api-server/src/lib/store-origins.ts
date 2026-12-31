import { getAdminSupabase } from "./supabase";
import { PLATFORM_SCOPE } from "./service-scope";

/** Verified store hostnames as CORS origins, cached briefly so a preflight does not hit the DB each time. */
const TTL_MS = 60_000;
let cache: { at: number; hosts: Set<string> } | null = null;

export async function isVerifiedStoreOrigin(origin: string): Promise<boolean> {
  let url: URL;
  try {
    url = new URL(origin);
  } catch {
    return false;
  }
  if (url.protocol !== "https:" || url.port !== "") return false;
  if (!cache || Date.now() - cache.at > TTL_MS) {
    const { data, error } = await getAdminSupabase(PLATFORM_SCOPE)
      .from("store_domains")
      .select("hostname")
      .not("verified_at", "is", null);
    if (error) return cache?.hosts.has(url.hostname) ?? false;
    cache = { at: Date.now(), hosts: new Set((data ?? []).map((r: { hostname: string }) => r.hostname.toLowerCase())) };
  }
  return cache.hosts.has(url.hostname);
}

export function clearStoreOriginCache(): void {
  cache = null;
}

/** The store's primary verified origin (`https://host`), the address its customers use; null when it has none yet. */
export async function storePrimaryOrigin(storeId: string): Promise<string | null> {
  const { data, error } = await getAdminSupabase(storeId)
    .from("store_domains")
    .select("hostname")
    .eq("store_id", storeId)
    .eq("is_primary", true)
    .not("verified_at", "is", null)
    .maybeSingle();
  if (error || !data?.hostname) return null;
  return `https://${String(data.hostname).toLowerCase()}`;
}
