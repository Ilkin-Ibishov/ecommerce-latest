import { isIP } from "node:net";
import { config } from "./config";
import { ownedR2Path, ownedStoragePath } from "./storage-path";

/** Maximum upstream icon bytes buffered by the PWA icon proxy (2 MB). */
export const MAX_ICON_FETCH_BYTES = 2 * 1024 * 1024;

const SUPABASE_ICON_BUCKETS = ["site-assets", "product-images"] as const;

export interface StorageOriginConfig {
  supabaseUrl?: string | null;
  r2PublicUrl?: string | null;
}

function isForbiddenHostname(rawHostname: string): boolean {
  const stripped = rawHostname.replace(/^\[|\]$/g, "").toLowerCase();
  if (!stripped || stripped.endsWith(".")) return true;
  if (
    stripped === "localhost" ||
    stripped.endsWith(".localhost") ||
    stripped.endsWith(".local") ||
    stripped.endsWith(".internal") ||
    stripped === "wsrv.nl" ||
    stripped.endsWith(".wsrv.nl")
  ) {
    return true;
  }
  return isIP(stripped) !== 0;
}

/**
 * Verifies that `rawUrl` is an HTTPS object URL belonging to `storeId` on our
 * configured R2 public CDN or Supabase Storage origin. Returns the normalized URL
 * or `null` when invalid, unowned, or targeting a forbidden/unconfigured origin.
 */
export function validateOwnedStoreAssetUrl(
  rawUrl: string | null | undefined,
  storeId: string,
  origins?: StorageOriginConfig,
): string | null {
  if (!rawUrl || !storeId || rawUrl.includes("\\") || /[\x00-\x1f\x7f]/.test(rawUrl)) return null;
  const trimmed = rawUrl.trim();
  if (!trimmed) return null;

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return null;
  }
  if (parsed.protocol !== "https:" || parsed.username || parsed.password) return null;
  if (parsed.search || parsed.hash || trimmed.includes("?") || trimmed.includes("#")) return null;
  if (isForbiddenHostname(parsed.hostname)) return null;

  const r2PublicUrl = (origins?.r2PublicUrl !== undefined ? origins.r2PublicUrl : config.r2PublicUrl)?.trim() ?? "";
  if (r2PublicUrl && ownedR2Path(trimmed, r2PublicUrl, storeId)) {
    return parsed.toString();
  }

  const supabaseUrl = (origins?.supabaseUrl !== undefined ? origins.supabaseUrl : config.supabaseUrl)?.trim() ?? "";
  if (supabaseUrl) {
    for (const bucket of SUPABASE_ICON_BUCKETS) {
      if (ownedStoragePath(trimmed, bucket, storeId, supabaseUrl)) {
        return parsed.toString();
      }
    }
  }

  return null;
}

/**
 * Validates `logo_url` / `favicon_url` saved via `PATCH /api/site-settings`.
 * Allows HTTPS owned storage URLs everywhere, and outside production also allows
 * a clean (no query/hash/userinfo) local Supabase `http://127.0.0.1` / `http://localhost`
 * storage URL matching the configured `SUPABASE_URL` for local dev and CI tests.
 */
export function isAllowedSiteAssetSettingUrl(rawUrl: string, storeId: string): boolean {
  if (validateOwnedStoreAssetUrl(rawUrl, storeId)) return true;
  if (config.isProductionRuntime || !rawUrl || !storeId) return false;
  if (rawUrl.includes("\\") || /[\x00-\x1f\x7f]/.test(rawUrl)) return false;
  const trimmed = rawUrl.trim();
  const supaUrl = config.supabaseUrl;
  if (!trimmed || !supaUrl || trimmed.includes("?") || trimmed.includes("#")) return false;
  try {
    const parsed = new URL(trimmed);
    const parsedSupa = new URL(supaUrl);
    const host = parsedSupa.hostname.toLowerCase();
    if (parsedSupa.protocol !== "http:" || (host !== "127.0.0.1" && host !== "localhost")) return false;
    if (parsed.username || parsed.password || parsed.search || parsed.hash) return false;
    if (parsed.origin !== parsedSupa.origin) return false;
  } catch {
    return false;
  }
  return SUPABASE_ICON_BUCKETS.some((bucket) => ownedStoragePath(trimmed, bucket, storeId, supaUrl) !== null);
}

/**
 * Reads up to `maxBytes` from a Fetch `Response`, cancelling the stream early
 * if `Content-Length` or streamed bytes exceed the cap. Returns `null` on cap breach.
 */
export async function readResponseBytesWithLimit(
  res: Response,
  maxBytes: number = MAX_ICON_FETCH_BYTES,
): Promise<Buffer | null> {
  const rawLength = res.headers?.get?.("content-length");
  if (rawLength) {
    const trimmedLen = rawLength.trim();
    if (/^\d+$/.test(trimmedLen)) {
      const declared = Number(trimmedLen);
      if (!Number.isFinite(declared) || declared > maxBytes) {
        if (res.body) await res.body.cancel().catch(() => {});
        return null;
      }
    }
  }

  if (!res.body) {
    const ab = await res.arrayBuffer();
    return ab.byteLength <= maxBytes ? Buffer.from(ab) : null;
  }

  const reader = res.body.getReader();
  const chunks: Buffer[] = [];
  let total = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value || value.byteLength === 0) continue;
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel().catch(() => {});
        return null;
      }
      chunks.push(Buffer.from(value));
    }
    return Buffer.concat(chunks, total);
  } catch {
    await reader.cancel().catch(() => {});
    return null;
  } finally {
    reader.releaseLock();
  }
}

/**
 * Fetches `url` with `redirect: "error"`, a timeout, and a 2 MB streaming cap.
 * Returns `null` on non-2xx status, redirect, timeout, network error, or cap breach.
 */
export async function fetchIconBytes(
  url: string,
  timeoutMs: number,
  fetchImpl: typeof fetch = fetch,
  maxBytes: number = MAX_ICON_FETCH_BYTES,
): Promise<Buffer | null> {
  try {
    const res = await fetchImpl(url, {
      headers: { Accept: "image/png" },
      redirect: "error",
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (res.ok) return await readResponseBytesWithLimit(res, maxBytes);
    if (res.body) await res.body.cancel().catch(() => {});
  } catch {
    // caller falls back
  }
  return null;
}
