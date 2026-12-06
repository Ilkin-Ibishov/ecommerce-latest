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
