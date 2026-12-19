import { createClient } from "@supabase/supabase-js";
import type { Database } from "@workspace/supabase-types";

/**
 * The first store: the column default in `20261206130100_t1_add_store_id_columns.sql`, the same value as
 * `DEFAULT_STORE_ID` in `src/lib/request-store.ts`. Kept as a literal so importing it reads no env and
 * loads no server code: offline unit tests import it too.
 */
export const DEFAULT_STORE_ID = "00000000-0000-4000-8000-000000000001";

/** Service-role client that sends `x-store-id` (pass null to send none). Reads env only when called. */
export function serviceClient(storeId: string | null = DEFAULT_STORE_ID) {
  return createClient<Database>(process.env.SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, {
    auth: { autoRefreshToken: false, persistSession: false },
    ...(storeId ? { global: { headers: { "x-store-id": storeId } } } : {}),
  });
}

/** Anonymous client, with no store header unless one is given. Reads env only when called. */
export function anonClient(storeId: string | null = null) {
  return createClient<Database>(process.env.SUPABASE_URL!, process.env.SUPABASE_ANON_KEY!, {
    auth: { autoRefreshToken: false, persistSession: false },
    ...(storeId ? { global: { headers: { "x-store-id": storeId } } } : {}),
  });
}
