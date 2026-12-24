import { createBrowserClient } from "@supabase/ssr";
import { processLock, type SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@workspace/supabase-types";
import { resolveSupabaseEnv } from "../env";
import { storeFetch } from "../store-context";

const { url: SUPABASE_URL, anonKey: SUPABASE_ANON_KEY } = resolveSupabaseEnv(
  import.meta.env as Record<string, string | undefined>
);

let _client: SupabaseClient<Database> | null = null;

export function createClient(): SupabaseClient<Database> {
  if (!_client) {
    if (!SUPABASE_URL || !SUPABASE_ANON_KEY) {
      console.warn("[Supabase] Missing VITE_SUPABASE_URL or VITE_SUPABASE_ANON_KEY env vars.");
    }
    _client = createBrowserClient<Database>(
      SUPABASE_URL || "https://placeholder.supabase.co",
      SUPABASE_ANON_KEY || "placeholder-key",
      {
        global: { fetch: storeFetch },
        // The session lock stays inside this tab. The default browser-wide Web Lock was never granted on an
        // Android phone (Dec 24, #670): every read waited for it, even after the saved session was removed.
        auth: { lock: processLock },
      }
    );
  }
  return _client;
}

/**
 * Storage key of the store session: supabase-js names it sb-<project ref>-auth-token, the ref being the first
 * label of the project URL's host. The platform session keeps its own name (PLATFORM_AUTH_COOKIE).
 */
export function storeAuthStorageKey(url: string = SUPABASE_URL): string {
  try {
    return `sb-${new URL(url).hostname.split(".")[0]}-auth-token`;
  } catch {
    return "sb-placeholder-auth-token";
  }
}

export function isSupabaseConfigured(): boolean {
  return !!(SUPABASE_URL && SUPABASE_ANON_KEY);
}
