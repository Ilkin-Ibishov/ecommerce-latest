import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@workspace/supabase-types";
import { resolveSupabaseEnv } from "./env";
import { storeIdOf } from "./store-scope";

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

/**
 * Legacy resolver kept for the SEC-001 exploration test: bearer token -> user and service client when the
 * user is an admin of the request's store, else null. The Express middlewares in middlewares/ are the
 * real guards; do not use this in routes.
 */
export async function requireAdmin(req: any): Promise<{ user: any; admin: any; storeId: string } | null> {
  const token = req.headers.authorization?.replace("Bearer ", "");
  if (!token) return null;
  const supabase = getSupabase(token);
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return null;
  const admin = getAdminSupabase();
  const { data: profile } = await (admin as any)
    .from("users")
    .select("role, store_id")
    .eq("id", user.id)
    .eq("store_id", storeIdOf(req))
    .single();
  if (profile?.role !== "admin") return null;
  return { user, admin, storeId: profile.store_id as string };
}
