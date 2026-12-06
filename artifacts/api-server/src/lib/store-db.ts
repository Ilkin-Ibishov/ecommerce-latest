import type { SupabaseClient } from "@supabase/supabase-js";
import { getAdminSupabase } from "./supabase";
import { STORE_SCOPED_TABLES } from "./store-scope";
import { assertRpcAllowed } from "./store-rpc";

/**
 * Store-scoped database handle (design note t3-api-store-scoping.md §2.2).
 *
 * Wraps the service-role client, which bypasses RLS. For every store-scoped table:
 *  - select / update / delete get `.eq("store_id", id)` automatically;
 *  - insert / upsert stamp `store_id` on every row and throw when a row names another store.
 * A table not in STORE_SCOPED_TABLES is refused: it needs a visible getAdminSupabase() call.
 * Joins (`select("*, other(*)")`) are filtered on the root table only; the T1 composite foreign keys
 * keep joined rows in the same store.
 */
export class StoreScopeError extends Error {}

const scoped = new Set<string>(STORE_SCOPED_TABLES);

function stamp(rows: unknown, storeId: string): unknown {
  const one = (row: unknown): unknown => {
    if (row === null || typeof row !== "object") return row;
    const r = row as Record<string, unknown>;
    if (r.store_id !== undefined && r.store_id !== storeId) {
      throw new StoreScopeError("Row names a different store");
    }
    return { ...r, store_id: storeId };
  };
  return Array.isArray(rows) ? rows.map(one) : one(rows);
}

export interface StoreDb {
  readonly storeId: string;
  // Same surface as the Supabase client for the verbs routes use.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  from(table: string): any;
  rpc: SupabaseClient["rpc"];
  /** Escape hatch for storage and auth calls that are not table queries. */
  readonly raw: SupabaseClient;
}

export function createStoreDb(client: SupabaseClient, storeId: string): StoreDb {
  if (!storeId) throw new StoreScopeError("storeDb needs a store id");
  return {
    storeId,
    raw: client,
    rpc: ((...args: Parameters<SupabaseClient["rpc"]>) => {
      assertRpcAllowed(String(args[0]), storeId);
      return client.rpc(...args);
    }) as SupabaseClient["rpc"],
    from(table: string) {
      if (!scoped.has(table)) {
        throw new StoreScopeError(`Table "${table}" is not store-scoped; use getAdminSupabase() explicitly`);
      }
      const base = client.from(table);
      return {
        select: (...a: unknown[]) => (base.select as (...x: unknown[]) => any)(...a).eq("store_id", storeId),
        insert: (rows: unknown, opts?: object) => base.insert(stamp(rows, storeId) as never, opts as never),
        upsert: (rows: unknown, opts?: object) => base.upsert(stamp(rows, storeId) as never, opts as never),
        update: (values: Record<string, unknown>, opts?: object) => {
          if (values.store_id !== undefined && values.store_id !== storeId) {
            throw new StoreScopeError("Cannot move a row to another store");
          }
          return (base.update as (...x: unknown[]) => any)(values, opts).eq("store_id", storeId);
        },
        delete: (opts?: object) => (base.delete as (...x: unknown[]) => any)(opts).eq("store_id", storeId),
      };
    },
  };
}

/** The request's store-scoped handle. Throws when storeContext has not run. */
export function storeDb(req: { store?: { id: string } }): StoreDb {
  if (!req.store) throw new StoreScopeError("storeContext middleware did not run");
  return createStoreDb(getAdminSupabase(), req.store.id);
}
