/**
 * Control-Plane Supabase browser client.
 * Used exclusively by /platform/* pages to authenticate super admins.
 * The control plane normally shares the stores' Supabase project (schema control_plane,
 * design note control-plane-schema), so this client keeps its session under its own
 * cookie name: a platform sign-in and a store sign-in in one browser never replace each other.
 */
import { createBrowserClient } from "@supabase/ssr";
import type { SupabaseClient } from "@supabase/supabase-js";

const CP_URL = import.meta.env.VITE_CONTROL_PLANE_SUPABASE_URL as string | undefined;
const CP_ANON_KEY = import.meta.env.VITE_CONTROL_PLANE_SUPABASE_ANON_KEY as string | undefined;

/** Cookie and storage key of the platform session, apart from the store session's sb-<ref>-auth-token. */
export const PLATFORM_AUTH_COOKIE = "sb-platform-auth-token";

let _cpClient: SupabaseClient | null = null;

export function getControlPlaneClient(): SupabaseClient {
  if (!_cpClient) {
    if (!CP_URL || !CP_ANON_KEY) {
      console.warn("[Platform] Missing VITE_CONTROL_PLANE_SUPABASE_URL or VITE_CONTROL_PLANE_SUPABASE_ANON_KEY.");
    }
    _cpClient = createBrowserClient(
      CP_URL || "https://placeholder.supabase.co",
      CP_ANON_KEY || "placeholder-key",
      { cookieOptions: { name: PLATFORM_AUTH_COOKIE } },
    );
  }
  return _cpClient;
}

export function isControlPlaneConfigured(): boolean {
  return !!(CP_URL && CP_ANON_KEY);
}
