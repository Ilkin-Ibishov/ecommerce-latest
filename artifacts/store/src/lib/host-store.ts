import platformConfig from "../../landing/platform-config.json";

export type HostKind =
  | { kind: "platform" }
  | { kind: "store"; hostname: string };

const SLUG_LABEL = /^[a-z0-9](?:[a-z0-9-]{1,28}[a-z0-9])$/;

export function platformDomain(): string {
  return (import.meta.env.VITE_PLATFORM_DOMAIN ?? platformConfig.domain).toLowerCase();
}

/** #757: the platform's support WhatsApp (the landing's quote number); empty when the owner has not set one. */
export function platformSupportWhatsapp(): string {
  return platformConfig.contactWhatsapp.trim();
}

/**
 * Decides whether a hostname is the platform itself (current single-store behaviour)
 * or a store subdomain `<slug>.<platformDomain>` that must be resolved via the API.
 * localhost, IPs, foreign hosts, the apex and `www` stay on the platform path.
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
 * True for a shop's own domain or its www (#415): not the platform or its subdomains, not local, not a provider host.
 */
export function isOwnDomainHost(hostname: string, domain: string = platformDomain()): boolean {
  const host = hostname.toLowerCase();
  if (!host.includes(".") || /^\d+(\.\d+){3}$/.test(host)) return false;
  if (host === domain || host.endsWith(`.${domain}`)) return false;
  return !/\.(vercel\.app|workers\.dev|pages\.dev)$/.test(host);
}

/**
 * `www.<own domain>` and the apex both reach the storefront (Cloudflare custom hostnames, #415), but the store lives
 * on one of them. Returns the apex for a www host, or null. The platform's own hosts and provider hosts stay put.
 */
export function ownDomainApex(hostname: string, domain: string = platformDomain()): string | null {
  const host = hostname.toLowerCase();
  if (!host.startsWith("www.")) return null;
  const apex = host.slice(4);
  return apex.includes(".") && isOwnDomainHost(apex, domain) ? apex : null;
}

/**
 * Where an own-domain page should move to: the other half of the pair when the store says it is primary, or the
 * apex when a www host belongs to no store ("missing", the apex is primary). Null: stay, also when the API failed.
 */
export function pairTarget(hostname: string, lookup: { primary_origin?: string } | "missing" | null, domain: string = platformDomain()): string | null {
  const host = hostname.toLowerCase();
  if (!isOwnDomainHost(host, domain) || lookup === null) return null;
  if (lookup === "missing") return ownDomainApex(host, domain);
  let primary = "";
  try {
    primary = new URL(lookup.primary_origin ?? "").hostname.toLowerCase();
  } catch {
    return null;
  }
  const partner = host.startsWith("www.") ? host.slice(4) : `www.${host}`;
  return primary === partner ? primary : null;
}
