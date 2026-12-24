import platformConfig from "../../landing/platform-config.json";

export type HostKind =
  | { kind: "platform" }
  | { kind: "store"; hostname: string };

const SLUG_LABEL = /^[a-z0-9](?:[a-z0-9-]{1,28}[a-z0-9])$/;

export function platformDomain(): string {
  return (import.meta.env.VITE_PLATFORM_DOMAIN ?? platformConfig.domain).toLowerCase();
}

/**
 * Decides whether a hostname is the platform itself (current single-store behaviour)
 * or a store subdomain `<slug>.<platformDomain>` that must be resolved via the API.
 * localhost, IPs, *.vercel.app, the apex and `www` stay on the platform path.
 */
export function classifyHost(hostname: string, domain: string = platformDomain()): HostKind {
  const host = hostname.toLowerCase();
  const suffix = `.${domain}`;
  if (!host.endsWith(suffix)) return { kind: "platform" };
  const label = host.slice(0, -suffix.length);
  if (label === "www" || !SLUG_LABEL.test(label)) return { kind: "platform" };
  return { kind: "store", hostname: host };
}

/**
 * `www.<own domain>` reaches the storefront too (Cloudflare custom hostnames, #415), but the store lives on the
 * apex: returns the apex to move to, or null. The platform's own hosts, local hosts and provider hosts stay put.
 */
export function ownDomainApex(hostname: string, domain: string = platformDomain()): string | null {
  const host = hostname.toLowerCase();
  if (!host.startsWith("www.")) return null;
  const apex = host.slice(4);
  if (!apex.includes(".") || apex === domain || apex.endsWith(`.${domain}`)) return null;
  if (/\.(vercel\.app|workers\.dev|pages\.dev)$/.test(apex)) return null;
  return apex;
}
