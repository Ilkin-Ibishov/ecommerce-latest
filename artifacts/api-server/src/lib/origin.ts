/**
 * CORS origin check. An origin is allowed when it is in the explicit list,
 * or when it is an https subdomain of the platform domain (PLATFORM_DOMAIN),
 * so a new store host needs no redeploy of the API.
 */
const SLUG_LABEL = /^[a-z0-9](?:[a-z0-9-]{1,28}[a-z0-9])$/;

export function isAllowedOrigin(
  origin: string | undefined,
  allowed: readonly string[],
  platformDomain: string | undefined,
): boolean {
  if (!origin) return true;
  if (allowed.includes(origin)) return true;
  const domain = platformDomain?.trim().toLowerCase();
  if (!domain) return false;
  let url: URL;
  try {
    url = new URL(origin);
  } catch {
    return false;
  }
  if (url.protocol !== "https:" || url.port !== "") return false;
  const suffix = `.${domain}`;
  if (!url.hostname.endsWith(suffix)) return false;
  return SLUG_LABEL.test(url.hostname.slice(0, -suffix.length));
}
