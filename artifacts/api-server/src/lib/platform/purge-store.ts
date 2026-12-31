/**
 * Hard delete of one shared store's data after its retention window (design note store-deletion-retention).
 * Order: database function first (it refuses the default store and any store that is not suspended or archived),
 * then the store's storage prefix, then its Auth users. Every step is safe to run again after a partial failure.
 */
import { getAdminSupabase } from "../supabase";
import { purgeR2StorePrefix } from "../object-storage";
import { DEFAULT_STORE_ID } from "@workspace/common";

export { DEFAULT_STORE_ID };
const BUCKETS = ["product-images", "site-assets"] as const;
const PAGE = 100;

type Db = ReturnType<typeof getAdminSupabase>;

export interface PurgeSummary {
  tables: Record<string, number>;
  storageObjectsRemoved: number;
  authUsersRemoved: number;
}

/** Every object path under `prefix`, walking folders. Storage lists folders as entries without an id. */
async function listObjects(db: Db, bucket: string, prefix: string): Promise<string[]> {
  const paths: string[] = [];
  for (let offset = 0; ; offset += PAGE) {
    const { data, error } = await db.storage.from(bucket).list(prefix, { limit: PAGE, offset });
    if (error) throw new Error(`storage list ${bucket}/${prefix}: ${error.message}`);
    if (!data?.length) break;
    for (const entry of data) {
      const path = `${prefix}/${entry.name}`;
      if (entry.id) paths.push(path);
      else paths.push(...(await listObjects(db, bucket, path)));
    }
    if (data.length < PAGE) break;
  }
  return paths;
}

async function removeStoragePrefix(db: Db, storeId: string): Promise<number> {
  let removed = 0;
  for (const bucket of BUCKETS) {
    const paths = await listObjects(db, bucket, storeId);
    for (let i = 0; i < paths.length; i += PAGE) {
      const { error } = await db.storage.from(bucket).remove(paths.slice(i, i + PAGE));
      if (error) throw new Error(`storage remove ${bucket}: ${error.message}`);
    }
    removed += paths.length;
  }
  return removed;
}

/** Per-store Auth users carry `<digits>.<store_id>@phoneauth.internal` (lib/phone-auth.ts), so a retry can find them again. */
async function removeAuthUsers(db: Db, storeId: string): Promise<number> {
  const suffix = `.${storeId}@phoneauth.internal`;
  const ids: string[] = [];
  for (let page = 1; ; page++) {
    const { data, error } = await db.auth.admin.listUsers({ page, perPage: 1000 });
    if (error) throw new Error(`auth list: ${error.message}`);
    for (const u of data.users) if (u.email?.toLowerCase().endsWith(suffix)) ids.push(u.id);
    if (data.users.length < 1000) break;
  }
  for (const id of ids) {
    const { error } = await db.auth.admin.deleteUser(id);
    if (error) throw new Error(`auth delete: ${error.message}`);
  }
  return ids.length;
}

export async function purgeSharedStore(storeId: string, db: Db = getAdminSupabase(storeId)): Promise<PurgeSummary> {
  if (storeId === DEFAULT_STORE_ID) throw new Error("the default store cannot be purged");
  const { data, error } = await (db as any).rpc("purge_store_data", { p_store_id: storeId });
  if (error) throw new Error(`purge_store_data: ${error.message}`);
  const supabaseRemoved = await removeStoragePrefix(db, storeId);
  const r2Removed = await purgeR2StorePrefix(storeId);
  const storageObjectsRemoved = supabaseRemoved + r2Removed;
  const authUsersRemoved = await removeAuthUsers(db, storeId);
  return { tables: (data ?? {}) as Record<string, number>, storageObjectsRemoved, authUsersRemoved };
}
