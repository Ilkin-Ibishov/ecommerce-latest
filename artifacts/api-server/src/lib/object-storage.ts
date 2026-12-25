import { getAdminSupabase } from "./supabase";
import { config } from "./config";
import { createR2Client, resolveR2Config, type R2Client } from "./r2-client";
import { parseOwnedStorageObject, type OwnedStorageObject } from "./storage-path";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

let cachedR2: { signature: string; client: R2Client | null } | null = null;
let ensuredProductImagesBucket = false;

function getR2Client(): R2Client | null {
  const cfg = resolveR2Config(process.env);
  if (!cfg) return null;
  const signature = `${cfg.accountId}:${cfg.bucket}:${cfg.publicUrl}:${cfg.accessKeyId}:${cfg.secretAccessKey.length}`;
  if (cachedR2 && cachedR2.signature === signature) return cachedR2.client;
  const client = createR2Client(cfg);
  cachedR2 = { signature, client };
  return client;
}

/** Reset cached R2 client and Supabase bucket flag (for tests changing env vars). */
export function resetObjectStorageCache(): void {
  cachedR2 = null;
  ensuredProductImagesBucket = false;
}

export function resolveOwnedStorageUrl(url: string, storeId: string): OwnedStorageObject | null {
  const r2 = getR2Client();
  return parseOwnedStorageObject(url, storeId, r2?.publicUrl ?? (config.r2PublicUrl || null), config.supabaseUrl || undefined);
}

export async function uploadObject(params: {
  key: string;
  body: Buffer | Uint8Array;
  contentType: string;
  supabaseBucket: "product-images" | "site-assets";
}): Promise<string> {
  const r2 = getR2Client();
  if (r2) {
    return r2.putObject(params.key, params.body, params.contentType);
  }

  const supabase = getAdminSupabase();
  if (params.supabaseBucket === "product-images" && !ensuredProductImagesBucket) {
    const { data: buckets } = await supabase.storage.listBuckets();
    if (!buckets?.find((b) => b.name === params.supabaseBucket)) {
      await supabase.storage.createBucket(params.supabaseBucket, { public: true, fileSizeLimit: 10485760 });
    }
    ensuredProductImagesBucket = true;
  }
  const { error } = await supabase.storage
    .from(params.supabaseBucket)
    .upload(params.key, params.body, { contentType: params.contentType, upsert: false });
  if (error) {
    throw new Error(`Upload failed: ${error.message}`);
  }
  const { data } = supabase.storage.from(params.supabaseBucket).getPublicUrl(params.key);
  return data.publicUrl;
}

export async function deleteOwnedObjectByUrl(url: string, storeId: string): Promise<boolean> {
  const r2 = getR2Client();
  const owned = parseOwnedStorageObject(url, storeId, r2?.publicUrl ?? (config.r2PublicUrl || null), config.supabaseUrl || undefined);
  if (!owned) return false;

  if (owned.provider === "r2") {
    if (!r2) return false;
    await r2.deleteObject(owned.key);
    return true;
  }

  const supabase = getAdminSupabase();
  const { error } = await supabase.storage.from(owned.bucket).remove([owned.path]);
  if (error) {
    throw new Error(`Failed to delete storage object: ${error.message}`);
  }
  return true;
}

export async function purgeR2StorePrefix(storeId: string): Promise<number> {
  if (!UUID_RE.test(storeId)) {
    throw new Error(`Invalid storeId for R2 purge: ${storeId}`);
  }
  const r2 = getR2Client();
  if (!r2) return 0;
  return r2.deleteByPrefix(`${storeId}/`);
}
