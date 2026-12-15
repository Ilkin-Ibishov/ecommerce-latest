/**
 * Short-TTL in-memory cache for verified, active `host -> store` resolution in `storeContext`.
 * Mirrors the 60s CORS origin cache (`store-origins.ts`) so a storefront page load (5-6 parallel API
 * calls) does not repeat the same `store_domains` lookup on every request.
 */
export interface CachedStoreContext {
  id: string;
  slug: string;
  status: string;
}

const TTL_MS = 30_000;
const cache = new Map<string, { store: CachedStoreContext; expiresAt: number }>();

export function getCachedStoreByHost(host: string, now = Date.now()): CachedStoreContext | null {
  const key = host.trim().toLowerCase();
  const entry = cache.get(key);
  if (!entry) return null;
  if (now >= entry.expiresAt) {
    cache.delete(key);
    return null;
  }
  return entry.store;
}

export function setCachedStoreByHost(host: string, store: CachedStoreContext, now = Date.now()): void {
  if (store.status !== "active") return;
  cache.set(host.trim().toLowerCase(), { store, expiresAt: now + TTL_MS });
}

export function invalidateStoreHostCache(storeId?: string): void {
  if (!storeId) {
    cache.clear();
    return;
  }
  for (const [host, entry] of cache.entries()) {
    if (entry.store.id === storeId) {
      cache.delete(host);
    }
  }
}
