/**
 * Control_Plane Supabase client (R9.1, R9.7, R9.8).
 *
 * Returns a typed SupabaseClient bound to schema `control_plane` (design note
 * control-plane-schema): the control plane shares the store's Supabase project
 * but never its `public` tables. This is the ONLY client that `routes/platform/*` may use.
 *
 * The existing `getSupabase()`/`getAdminSupabase()` (store database) are
 * unchanged and are never used by platform routes.
 */
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import type { ControlPlaneDatabase } from "@workspace/supabase-types";
import { resolveControlPlaneEnv } from "./env";

/** The Postgres schema that holds the control-plane tables. */
export const CONTROL_PLANE_SCHEMA = "control_plane" as const;

/**
 * Returns a Supabase client connected to the Control_Plane database.
 * Uses the service-role key for full access (server-side only).
 * Auth: no autoRefresh, no persistSession (mirrors the store client pattern).
 */
export function getControlPlaneSupabase(): SupabaseClient<ControlPlaneDatabase, typeof CONTROL_PLANE_SCHEMA> {
  const { url, serviceKey } = resolveControlPlaneEnv(process.env);
  return createClient<ControlPlaneDatabase, typeof CONTROL_PLANE_SCHEMA>(url, serviceKey, {
    auth: { autoRefreshToken: false, persistSession: false },
    db: { schema: CONTROL_PLANE_SCHEMA },
  });
}
