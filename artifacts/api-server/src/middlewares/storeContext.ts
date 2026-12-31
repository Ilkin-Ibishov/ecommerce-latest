import type { Request, Response, NextFunction } from "express";
import { getAdminSupabase } from "../lib/supabase";
import { PLATFORM_SCOPE } from "../lib/service-scope";
import { logger } from "../lib/logger";
import { FIRST_STORE_ID } from "../lib/store-scope";
import { config } from "../lib/config";
import { getCachedStoreByHost, getStoreHostCacheEpoch, setCachedStoreByHost } from "../lib/store-host-cache";

const HOSTNAME = /^[a-z0-9]([a-z0-9.-]{0,251}[a-z0-9])?$/;

/** Paths that run without a store (design note §2.1). Matched against req.path under /api. */
const EXEMPT = [/^\/health/, /^\/public\/store-by-host/, /^\/public\/signup/, /^\/public\/pwa/, /^\/platform\//, /^\/store-metrics/];

/**
 * GET/HEAD /platform/notifications is a store-admin proxy (requireAdmin), not a super-admin
 * platform endpoint, so it must still resolve its store from the request host.
 */
function isStoreExempt(req: Pick<Request, "method" | "path">): boolean {
  if ((req.method === "GET" || req.method === "HEAD") && /^\/platform\/notifications\/?$/.test(req.path)) {
    return false;
  }
  return EXEMPT.some((re) => re.test(req.path));
}

export function hostFromRequest(req: Pick<Request, "headers">): string | null {
  const explicit = req.headers["x-store-host"];
  let host = typeof explicit === "string" ? explicit : "";
  if (!host && typeof req.headers.origin === "string") {
    try {
      host = new URL(req.headers.origin).hostname;
    } catch {
      host = "";
    }
  }
  host = host.trim().toLowerCase();
  return HOSTNAME.test(host) ? host : null;
}

export function isFirstStoreHost(host: string): boolean {
  if (config.allowDefaultStore && (host === "localhost" || host === "127.0.0.1")) return true;
  return config.legacyFirstStoreHosts
    .split(",")
    .map((h) => h.trim().toLowerCase())
    .filter(Boolean)
    .includes(host);
}

/**
 * Resolves the store for the request from store_domains and sets req.store.
 * When ALLOW_DEFAULT_STORE is explicitly enabled outside production, a request with no host header
 * falls back to FIRST_STORE_ID. Without it (and always in production), an unresolved host is an error.
 */
export async function storeContext(req: Request, res: Response, next: NextFunction): Promise<void> {
  if (isStoreExempt(req)) {
    next();
    return;
  }
  const host = hostFromRequest(req);

  // Hosts that belong to the first store without a store_domains row: localhost outside production (dev, E2E),
  // and the hostnames listed in LEGACY_FIRST_STORE_HOSTS (e.g. test.satio.website).
  if (host && isFirstStoreHost(host)) {
    req.store = { id: FIRST_STORE_ID, slug: "", status: "active" };
    next();
    return;
  }

  if (!host) {
    if (config.allowDefaultStore) {
      req.store = { id: FIRST_STORE_ID, slug: "", status: "active" };
      next();
      return;
    }
    res.status(400).json({ error: "Store host required" });
    return;
  }

  const cached = getCachedStoreByHost(host);
  if (cached) {
    req.store = cached;
    next();
    return;
  }

  const epochBeforeLookup = getStoreHostCacheEpoch();
  const { data, error } = await getAdminSupabase(PLATFORM_SCOPE)
    .from("store_domains")
    .select("verified_at, stores!inner(id, slug, status)")
    .ilike("hostname", host)
    .maybeSingle();
  if (error) {
    (req.log ?? logger).error({ err: error }, "store context lookup failed");
    res.status(500).json({ error: "Internal server error" });
    return;
  }
  if (!data || !data.verified_at || !data.stores) {
    res.status(404).json({ error: "Store not found" });
    return;
  }
  const { id, slug, status } = data.stores as { id: string; slug: string; status: string };
  if (status !== "active" && !(status === "provisioning" && req.path.startsWith("/public/"))) {
    res.status(403).json({ error: "Store is not active" });
    return;
  }
  req.store = { id, slug, status };
  if (status === "active") {
    setCachedStoreByHost(host, req.store, Date.now(), epochBeforeLookup);
  }
  next();
}
