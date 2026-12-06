import { getAdminSupabase } from "./supabase";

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
    const { data, error } = await (getAdminSupabase() as any)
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
