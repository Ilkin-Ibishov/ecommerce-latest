import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@workspace/supabase-types";
import { config } from "./config";
import { UUID_RE } from "./param";
import { PLATFORM_SCOPE, type ServiceScope } from "./service-scope";

export function getSupabase(accessToken?: string): SupabaseClient<Database> {
  const { url, anonKey } = config.supabase;
  return createClient<Database>(url, anonKey, {
    global: accessToken ? { headers: { Authorization: `Bearer ${accessToken}` } } : {},
    auth: { autoRefreshToken: false, persistSession: false },
  });
}

/**
 * Service-role client (#367). With a store id, the `x-store-id` header makes the database treat the connection as
 * that store: current_store_id() returns it, column defaults and RPC inserts land in it, and a trigger rejects a
 * write to another store's row (T2 DB contract). PLATFORM_SCOPE sends no store and is allowed only in the files the
 * `admin-client-allow-list` invariant lists. Anything else throws, so a missing store id never becomes "every store".
 * One client per request; never share it.
 */
export function getAdminSupabase(scope: ServiceScope): SupabaseClient<Database> {
  // SEC-006: fail fast instead of silently falling back to the anon key. A
  // missing service-role key must never yield an anon "admin" client subject to
  // RLS — that is a misconfiguration we want to surface loudly, not degrade.
  const { url, serviceKey } = config.supabase;
  if (!serviceKey) {
    throw new Error("SUPABASE_SERVICE_ROLE_KEY is required");
  }
  if (scope !== PLATFORM_SCOPE && !(typeof scope === "string" && UUID_RE.test(scope))) {
    throw new Error("getAdminSupabase needs a store id or PLATFORM_SCOPE");
  }
  return createClient<Database>(url, serviceKey, {
    global: scope === PLATFORM_SCOPE ? {} : { headers: { "x-store-id": scope } },
    auth: { autoRefreshToken: false, persistSession: false },
  });
}
