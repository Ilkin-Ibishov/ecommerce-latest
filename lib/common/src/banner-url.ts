export const LOCALE_PREFIX_RE = /^\/(?:az|ru|en)(?:\/|$)/i;

export function hasLocalePrefix(path: string): boolean {
  return LOCALE_PREFIX_RE.test(path.trim());
}

/**
 * Validates banner URLs (`cta_url` / `image_url`): allows empty/null, safe
 * single-slash relative paths (`/products`), or `http(s)://` URLs. Rejects
 * protocol-relative (`//...`) and dangerous schemes (`javascript:`, `data:`, `vbscript:`).
 */
export function isSafeBannerUrl(raw: unknown): boolean {
  if (raw === null || raw === undefined) return true;
  if (typeof raw !== "string") return false;
  const trimmed = raw.trim();
  if (!trimmed) return true;
  if (/[\r\n\0]/.test(trimmed)) return false;

  const compact = trimmed.replace(/[\u0000-\u0020]+/g, "").toLowerCase();
  if (compact.startsWith("//") || compact.startsWith("/\\")) return false;

  if (trimmed.startsWith("/")) {
    return true;
  }

  if (!/^https?:\/\//i.test(trimmed)) {
    return false;
  }

  try {
    const parsed = new URL(trimmed);
    return (parsed.protocol === "http:" || parsed.protocol === "https:") && parsed.hostname.length > 0;
  } catch {
    return false;
  }
}
