import { FIRST_STORE_ID } from "./store-scope";

const UUID_PREFIX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\//i;

function normalizeAndVerifyPrefix(rawPath: string, storeId: string, allowLegacyFirstStore: boolean): string | null {
  let path = rawPath.split(/[?#]/)[0] ?? "";
  try {
    path = decodeURIComponent(path);
  } catch {
    return null;
  }
  if (!path || path.includes("\\")) return null;
  if (path.split("/").some((seg) => seg === ".." || seg === "." || seg === "")) return null;
  if (path.startsWith(`${storeId.toLowerCase()}/`) || path.startsWith(`${storeId}/`)) return path;
  if (allowLegacyFirstStore && storeId.toLowerCase() === FIRST_STORE_ID && !UUID_PREFIX.test(path)) return path;
  return null;
}

/**
 * Storage path of an object in Supabase `bucket`, taken from a public URL, ONLY when the object belongs to `storeId`.
 * The service-role client can delete any object, so a URL an admin stored (logo_url, product image url) must
 * never be trusted: a URL naming another store's object returns null.
 * New objects live under `<store_id>/`; legacy objects have no store prefix and belong to the first store.
 */
export function ownedStoragePath(url: string, bucket: string, storeId: string): string | null {
  const marker = `/storage/v1/object/public/${bucket}/`;
  const idx = url.indexOf(marker);
  if (idx === -1) return null;
  return normalizeAndVerifyPrefix(url.slice(idx + marker.length), storeId, true);
}

/**
 * Object key in Cloudflare R2, taken from a public URL, ONLY when the URL matches `publicBaseUrl` and
 * the key starts with `<storeId>/`. R2 has no unprefixed legacy objects.
 */
export function ownedR2Path(url: string, publicBaseUrl: string, storeId: string): string | null {
  if (url.includes("\\")) return null;
  let parsedUrl: URL;
  let parsedBase: URL;
  try {
    parsedUrl = new URL(url);
    parsedBase = new URL(publicBaseUrl);
  } catch {
    return null;
  }
  if (parsedUrl.origin !== parsedBase.origin) return null;
  const basePath = parsedBase.pathname.replace(/\/+$/, "");
  if (basePath && !parsedUrl.pathname.startsWith(`${basePath}/`)) return null;
  const relativePath = parsedUrl.pathname.slice(basePath.length).replace(/^\/+/, "");
  return normalizeAndVerifyPrefix(relativePath, storeId, false);
}

export type OwnedStorageObject =
  | { provider: "r2"; key: string }
  | { provider: "supabase"; bucket: "product-images" | "site-assets"; path: string };

/**
 * Identify which storage provider owns `url` for `storeId`, or return null if foreign / unowned.
 */
export function parseOwnedStorageObject(
  url: string,
  storeId: string,
  r2PublicUrl?: string | null,
): OwnedStorageObject | null {
  if (r2PublicUrl) {
    const r2Key = ownedR2Path(url, r2PublicUrl, storeId);
    if (r2Key) return { provider: "r2", key: r2Key };
  }
  for (const bucket of ["site-assets", "product-images"] as const) {
    const supaPath = ownedStoragePath(url, bucket, storeId);
    if (supaPath) return { provider: "supabase", bucket, path: supaPath };
  }
  return null;
}
