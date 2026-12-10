import { FIRST_STORE_ID } from "./store-scope";

const UUID_PREFIX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\//i;

/**
 * Storage path of an object in `bucket`, taken from a public URL, ONLY when the object belongs to `storeId`.
 * The service-role client can delete any object, so a URL an admin stored (logo_url, product image url) must
 * never be trusted: a URL naming another store's object returns null.
 * New objects live under `<store_id>/`; legacy objects have no store prefix and belong to the first store.
 */
export function ownedStoragePath(url: string, bucket: string, storeId: string): string | null {
  const marker = `/storage/v1/object/public/${bucket}/`;
  const idx = url.indexOf(marker);
  if (idx === -1) return null;
  let path = url.slice(idx + marker.length).split(/[?#]/)[0] ?? "";
  try {
    path = decodeURIComponent(path);
  } catch {
    return null;
  }
  if (!path || path.split("/").some((seg) => seg === ".." || seg === "." || seg === "")) return null;
  if (path.startsWith(`${storeId.toLowerCase()}/`) || path.startsWith(`${storeId}/`)) return path;
  if (storeId.toLowerCase() === FIRST_STORE_ID && !UUID_PREFIX.test(path)) return path;
  return null;
}
