/**
 * Pure helpers for the own-domain page (#415, canvas AdminDomain): what the owner typed to a domain, and the
 * status pill and record labels for what the API answered.
 */
import type { OwnDomainCheckStatus, OwnDomainDnsRecord } from "@workspace/api-client-react";

/** "https://www.Gulnar.az/shop" → "gulnar.az". The API checks the result again; this only shapes the preview. */
export function cleanDomainInput(input: string): string {
  return input.trim().toLowerCase().replace(/^https?:\/\//, "").replace(/[/?#].*$/, "").replace(/\.$/, "").replace(/^www\./, "");
}

/** True when the cleaned input looks like a domain (letters, digits, hyphens, at least one dot, no IP). */
export function looksLikeDomain(host: string): boolean {
  if (/^\d+(\.\d+){3}$/.test(host)) return false;
  return /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/.test(host);
}

export type PillTone = "success" | "warning" | "danger" | "neutral";

/** The pill next to the domain name: one word on where the domain stands. */
export function domainPill(status: OwnDomainCheckStatus | null | undefined): { key: string; tone: PillTone } {
  switch (status) {
    case "active":
      return { key: "pill_active", tone: "success" };
    case "active_www":
      return { key: "pill_active_www", tone: "success" };
    case "waiting_for_txt":
    case "waiting_for_dns":
      return { key: "pill_waiting", tone: "warning" };
    case "issuing_certificate":
      return { key: "pill_certificate", tone: "warning" };
    case "hosting_error":
    case "hosting_add_failed":
    case "hosting_not_configured":
      return { key: "pill_error", tone: "danger" };
    default:
      return { key: "pill_unknown", tone: "neutral" };
  }
}

/** A Check answer that needs the owner to fix something, not just wait. */
export const isProblem = (status: OwnDomainCheckStatus | null | undefined): boolean => domainPill(status).tone === "danger";

/** Which line explains a record: our TXT proof, the CNAME for the domain itself, or the one for www. */
export function recordPurpose(r: OwnDomainDnsRecord, root: string): "txt" | "apex" | "www" {
  if (r.type === "TXT") return "txt";
  return r.name === root ? "apex" : "www";
}

export function recordStateKey(r: OwnDomainDnsRecord): string {
  return `state_${r.state ?? "unknown"}`;
}
