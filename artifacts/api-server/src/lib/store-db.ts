import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@workspace/supabase-types";
import { getAdminSupabase } from "./supabase";
import { STORE_SCOPED_TABLES, STORE_SCOPED_VIEW_NAMES, ID_KEYED_VIEW_NAMES } from "./store-scope";
import { storeIdOf } from "./store-scope";
import { assertRpcAllowed } from "./store-rpc";

/**
 * Store-scoped database handle (design note t3-api-store-scoping.md §2.2).
 *
 * Wraps the service-role client, which bypasses RLS. For every store-scoped table:
 *  - select / update / delete get `.eq("store_id", id)` automatically;
 *  - insert / upsert stamp `store_id` on every row and throw when a row names another store.
 * A table not in STORE_SCOPED_TABLES is refused: it needs a visible getAdminSupabase(storeId) call.
 * Joins (`select("*, other(*)")`) are filtered on the root table only; the T1 composite foreign keys
 * keep joined rows in the same store.
 */
export class StoreScopeError extends Error {}

const scoped = new Set<string>([...STORE_SCOPED_TABLES, ...STORE_SCOPED_VIEW_NAMES]);
const ID_KEYED_VIEWS = new Set<string>(ID_KEYED_VIEW_NAMES);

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

/** What helper functions need from a database handle: satisfied by the plain client and by StoreDb. */
export type DbHandle = Pick<SupabaseClient<Database>, "from" | "rpc">;

export interface StoreDb {
  readonly storeId: string;
  // Same surface as the Supabase client for the verbs routes use.
  // Typed like the plain client; the runtime wrapper below only adds the store scope.
  from: SupabaseClient<Database>["from"];
  rpc: SupabaseClient<Database>["rpc"];
  /** Escape hatch for storage and auth calls that are not table queries. */
  readonly raw: SupabaseClient<Database>;
}

export function createStoreDb(client: SupabaseClient<Database>, storeId: string): StoreDb {
  if (!storeId) throw new StoreScopeError("storeDb needs a store id");
  return {
    storeId,
    raw: client,
    rpc: ((...args: Parameters<SupabaseClient<Database>["rpc"]>) => {
      assertRpcAllowed(String(args[0]), storeId);
      return client.rpc(...args);
    }) as SupabaseClient<Database>["rpc"],
    from: ((table: string) => {
      if (ID_KEYED_VIEWS.has(table)) {
        // Read-only view without store_id; the caller filters by ids taken from store-scoped rows.
        return { select: (...a: unknown[]) => (client.from(table as never).select as (...x: unknown[]) => any)(...a) };
      }
      if (!scoped.has(table)) {
        throw new StoreScopeError(`Table "${table}" is not store-scoped; use getAdminSupabase(storeId) explicitly`);
      }
      const base = client.from(table as never) as unknown as ReturnType<SupabaseClient["from"]>;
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
    }) as unknown as SupabaseClient<Database>["from"],
  };
}

/** A store-scoped handle whose client also sends the store's `x-store-id`, so the database checks writes too. */
export function storeDbFor(storeId: string): StoreDb {
  return createStoreDb(getAdminSupabase(storeId), storeId);
}

/** The request's store-scoped handle. Throws when storeContext has not run. */
export function storeDb(req: { store?: { id: string } }): StoreDb {
  return storeDbFor(storeIdOf(req));
}

/**
 * The request's store-scoped handle, made on first use and then reused. For session middleware that may start its
 * read before the token is verified (verifyBearerUserAnd) and later hands the same handle on as req.admin.
 */
export function lazyStoreDb(req: { store?: { id: string } }): () => StoreDb {
  let db: StoreDb | undefined;
  return () => (db ??= storeDb(req));
}
