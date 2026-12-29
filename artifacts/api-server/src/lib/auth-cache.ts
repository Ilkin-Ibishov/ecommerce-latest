import { createHash } from "node:crypto";

/**
 * Short in-memory cache for the two auth reads every request makes (Supabase `getUser` and `get_team_access`).
 * Only reads (GET) use it and only successful results are stored. The cost: a revoked session or a removed role or
 * permission can keep READING for up to 30 s. Writes always check again. AUTH_CACHE_TTL_MS=0 turns it off.
 */
const MAX_ENTRIES = 1000;

/** 0 = do not cache this request. */
export function authCacheTtlMs(method: string | undefined): number {
  if (method !== "GET") return 0;
  const ms = Number(process.env.AUTH_CACHE_TTL_MS ?? 30_000);
  return Number.isFinite(ms) && ms > 0 ? ms : 0;
}

/** The token itself is never kept in memory as a key. */
export function tokenKey(authorization: string | undefined): string {
  return createHash("sha256").update(authorization ?? "").digest("hex");
}

export function createTtlCache<V>(maxEntries = MAX_ENTRIES) {
  const entries = new Map<string, { value: V; expires: number }>();
  return {
    get(key: string): V | undefined {
      const hit = entries.get(key);
      if (!hit) return undefined;
      if (hit.expires > Date.now()) return hit.value;
      entries.delete(key);
      return undefined;
    },
    set(key: string, value: V, ttlMs: number): void {
      // Map keeps insertion order, so the first key is the oldest one.
      if (entries.size >= maxEntries && !entries.has(key)) entries.delete(entries.keys().next().value as string);
      entries.set(key, { value, expires: Date.now() + ttlMs });
    },
    clear(): void {
      entries.clear();
    },
  };
}
