import { UUID_RE as UUID } from "./param";
import { config } from "./config";
import type { Request } from "express";
import { getAdminSupabase } from "./supabase";
import { PLATFORM_SCOPE } from "./service-scope";
import { DEFAULT_STORE_ID } from "@workspace/common";

/** The first store; the column default in `20261206130100_t1_add_store_id_columns.sql`. */
export { DEFAULT_STORE_ID };

const HOSTNAME = /^[a-z0-9]([a-z0-9.-]{0,251}[a-z0-9])?$/;

/** Hostname the browser is on: the Origin header, else the Host header. */
export function requestHostname(req: Pick<Request, "headers">): string {
  const origin = req.headers.origin;
  if (typeof origin === "string" && origin) {
    try {
      return new URL(origin).hostname.toLowerCase();
    } catch {
      /* fall through to Host */
    }
  }
  const host = req.headers.host;
  return typeof host === "string" ? host.split(":")[0]!.toLowerCase() : "";
}

/**
 * Which store a sign-in request is for. This only picks the store whose accounts
 * and WhatsApp sender are used; it never grants access to data (spec §3).
 * Production: the verified `store_domains` row of the request host, store active.
 * When `ALLOW_DEFAULT_STORE` is explicitly enabled outside production, `X-Store-Id` (a uuid)
 * or the first store is used and no database call is made.
 * Returns null for an unknown host.
 */
export async function resolveRequestStore(
  req: Pick<Request, "headers"> & { store?: { id: string } },
): Promise<{ storeId: string } | null> {
  // storeContext already resolved the host (X-Store-Host, Origin, legacy first-store hosts, active status).
  // Use that answer so sign-in and the rest of the API can never disagree about the store.
  if (req.store) return { storeId: req.store.id };
  if (config.allowDefaultStore) {
    const h = req.headers["x-store-id"];
    return { storeId: typeof h === "string" && UUID.test(h) ? h.toLowerCase() : DEFAULT_STORE_ID };
  }
  const host = requestHostname(req);
  if (!HOSTNAME.test(host)) return null;
  const { data, error } = await getAdminSupabase(PLATFORM_SCOPE)
    .from("store_domains")
    .select("store_id, verified_at, stores!inner(status)")
    .ilike("hostname", host)
    .maybeSingle();
  if (error) throw error;
  if (!data || !data.verified_at || data.stores?.status !== "active") return null;
  return { storeId: data.store_id as string };
}

/**
 * #536 (rbac-v1 §12.2 A2): where a team member signs in: the store's primary verified domain, else the host the
 * owner is working on. The admin always lives at /admin on the store's own site.
 */
export async function storeAdminUrl(req: Pick<Request, "headers">, storeId: string): Promise<string> {
  const { data } = await getAdminSupabase(storeId)
    .from("store_domains")
    .select("hostname")
    .eq("store_id", storeId)
    .eq("is_primary", true)
    .not("verified_at", "is", null)
    .maybeSingle();
  const host = (data as { hostname?: string } | null)?.hostname?.toLowerCase() || requestHostname(req);
  return `https://${host}/admin`;
}
