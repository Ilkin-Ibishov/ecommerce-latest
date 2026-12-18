import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@workspace/supabase-types";
import { resolveSupabaseEnv } from "./env";

const { url, anonKey, serviceKey } = resolveSupabaseEnv(process.env);

export function getSupabase(accessToken?: string): SupabaseClient<Database> {
  return createClient<Database>(url, anonKey, {
    global: accessToken ? { headers: { Authorization: `Bearer ${accessToken}` } } : {},
    auth: { autoRefreshToken: false, persistSession: false },
  });
}

/**
 * Service-role client. With a store id, the `x-store-id` header makes the database treat the connection as
 * that store: current_store_id() returns it, column defaults and RPC inserts land in it, and a trigger
 * rejects a write to another store's row (T2 DB contract). One client per request; never share it.
 */
export function getAdminSupabase(storeId?: string): SupabaseClient<Database> {
  // SEC-006: fail fast instead of silently falling back to the anon key. A
  // missing service-role key must never yield an anon "admin" client subject to
  // RLS — that is a misconfiguration we want to surface loudly, not degrade.
  if (!serviceKey) {
    throw new Error("SUPABASE_SERVICE_ROLE_KEY is required");
  }
  return createClient<Database>(url, serviceKey, {
    global: storeId ? { headers: { "x-store-id": storeId } } : {},
    auth: { autoRefreshToken: false, persistSession: false },
  });
}
