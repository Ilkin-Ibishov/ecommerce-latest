import { FIRST_STORE_ID } from "./store-scope";

const UUID_PREFIX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\//i;
const LOCAL_DEV_HOSTS = new Set(["127.0.0.1", "localhost"]);

function normalizeAndVerifyPrefix(rawPath: string, storeId: string, allowLegacyFirstStore: boolean): string | null {
  let path = rawPath.split(/[?#]/)[0] ?? "";
  try {
    path = decodeURIComponent(path);
  } catch {
    return null;
  }
  if (!path || path.includes("\\") || /[\x00-\x1f\x7f]/.test(path)) return null;
  if (path.split("/").some((seg) => seg === ".." || seg === "." || seg === "")) return null;
  if (path.toLowerCase().startsWith(`${storeId.toLowerCase()}/`)) return path;
  if (allowLegacyFirstStore && storeId.toLowerCase() === FIRST_STORE_ID && !UUID_PREFIX.test(path)) return path;
  return null;
}

/**
 * Storage path of an object in Supabase `bucket`, taken from a public URL, ONLY when the object belongs to `storeId`.
 * When `supabaseUrl` is supplied, the URL must also match its exact HTTPS origin and base path.
 * The service-role client can delete any object, so a URL an admin stored (logo_url, product image url) must
 * never be trusted: a URL naming another store's object returns null.
 * New objects live under `<store_id>/`; legacy objects have no store prefix and belong to the first store.
 */
export function ownedStoragePath(
  url: string,
  bucket: string,
  storeId: string,
  supabaseUrl?: string | null,
): string | null {
  if (!url || url.includes("\\")) return null;
  let parsedUrl: URL;
  try {
    parsedUrl = new URL(url);
  } catch {
    return null;
  }
  if (parsedUrl.username || parsedUrl.password) return null;

  const marker = `/storage/v1/object/public/${bucket}/`;
  let expectedPrefix = marker;
  if (supabaseUrl !== undefined) {
    if (!supabaseUrl || supabaseUrl.includes("\\")) return null;
    let parsedSupa: URL;
    try {
      parsedSupa = new URL(supabaseUrl);
    } catch {
      return null;
    }
    if (parsedSupa.username || parsedSupa.password) return null;
    const isLocalHttp = parsedSupa.protocol === "http:" && LOCAL_DEV_HOSTS.has(parsedSupa.hostname.toLowerCase());
    if (parsedSupa.protocol !== "https:" && !isLocalHttp) return null;
    if (parsedUrl.protocol !== parsedSupa.protocol || parsedUrl.origin !== parsedSupa.origin) return null;
    const basePath = parsedSupa.pathname.replace(/\/+$/, "");
    expectedPrefix = `${basePath}${marker}`;
  } else if (parsedUrl.protocol !== "https:") {
    return null;
  }

  if (!parsedUrl.pathname.startsWith(expectedPrefix)) return null;
  return normalizeAndVerifyPrefix(parsedUrl.pathname.slice(expectedPrefix.length), storeId, true);
}

/**
 * Object key in Cloudflare R2, taken from a public URL, ONLY when the URL matches `publicBaseUrl` and
 * the key starts with `<storeId>/`. R2 has no unprefixed legacy objects.
 */
export function ownedR2Path(url: string, publicBaseUrl: string, storeId: string): string | null {
  if (!url || !publicBaseUrl || url.includes("\\") || publicBaseUrl.includes("\\")) return null;
  let parsedUrl: URL;
  let parsedBase: URL;
  try {
    parsedUrl = new URL(url);
    parsedBase = new URL(publicBaseUrl);
  } catch {
    return null;
  }
  if (parsedUrl.protocol !== "https:" || parsedBase.protocol !== "https:") return null;
  if (parsedUrl.username || parsedUrl.password || parsedBase.username || parsedBase.password) return null;
  if (parsedUrl.origin !== parsedBase.origin) return null;
  const basePath = parsedBase.pathname.replace(/\/+$/, "");
  if (!parsedUrl.pathname.startsWith(`${basePath}/`)) return null;
  const relativePath = parsedUrl.pathname.slice(basePath.length + 1);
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
  supabaseUrl?: string | null,
): OwnedStorageObject | null {
  if (r2PublicUrl) {
    const r2Key = ownedR2Path(url, r2PublicUrl, storeId);
    if (r2Key) return { provider: "r2", key: r2Key };
  }
  for (const bucket of ["site-assets", "product-images"] as const) {
    const supaPath = ownedStoragePath(url, bucket, storeId, supabaseUrl);
    if (supaPath) return { provider: "supabase", bucket, path: supaPath };
  }
  return null;
}
