/**
 * Vercel calls for a store's own domain and its www pair (design note custom-domains, "Left to build" 2 and 3).
 * The DNS values are read from Vercel for each domain, never typed into the code. Not checked against the live API.
 */
import type { VercelEnv } from "../custom-domain";

type Fetch = typeof fetch;

export interface DnsRecord {
  type: "A" | "CNAME" | "TXT";
  name: string;
  /** null when Vercel gave no recommended value. */
  value: string | null;
}

export interface VercelAddResult {
  ok: boolean;
  /** false when the domain is in another Vercel account and needs Vercel's own TXT proof. */
  verified: boolean;
  verification: DnsRecord[];
}

async function call(cfg: VercelEnv, method: string, path: string, body: unknown, f: Fetch): Promise<Response> {
  const qs = cfg.teamId ? `?teamId=${encodeURIComponent(cfg.teamId)}` : "";
  return f(`https://api.vercel.com${path}${qs}`, {
    method,
    headers: { Authorization: `Bearer ${cfg.token}`, "Content-Type": "application/json" },
    body: body ? JSON.stringify(body) : undefined,
  });
}

interface VercelDomainBody {
  verified?: boolean;
  verification?: Array<{ type?: string; domain?: string; value?: string }>;
  error?: { code?: string };
}

/** Reads Vercel's `verification` list (type TXT, domain _vercel.<apex>) into records the owner adds. */
export function parseVerification(body: VercelDomainBody): DnsRecord[] {
  return (body.verification ?? [])
    .filter((v) => (v.type ?? "").toUpperCase() === "TXT" && v.domain && v.value)
    .map((v) => ({ type: "TXT" as const, name: v.domain as string, value: v.value as string }));
}

/** Adds one host to the project. `redirectTo` makes it a 308 redirect (the www half of the pair). */
export async function addProjectDomain(cfg: VercelEnv, host: string, redirectTo: string | null, f: Fetch = fetch): Promise<VercelAddResult> {
  const body = redirectTo ? { name: host, redirect: redirectTo, redirectStatusCode: 308 } : { name: host };
  const res = await call(cfg, "POST", `/v10/projects/${cfg.projectId}/domains`, body, f);
  const json = (await res.json().catch(() => ({}))) as VercelDomainBody;
  if (res.ok) return { ok: true, verified: json.verified !== false, verification: parseVerification(json) };
  if (res.status === 409 && json.error?.code === "domain_already_in_project") {
    return getProjectDomain(cfg, host, f);
  }
  return { ok: false, verified: false, verification: [] };
}

export async function getProjectDomain(cfg: VercelEnv, host: string, f: Fetch = fetch): Promise<VercelAddResult> {
  const res = await call(cfg, "GET", `/v9/projects/${cfg.projectId}/domains/${encodeURIComponent(host)}`, null, f);
  if (!res.ok) return { ok: false, verified: false, verification: [] };
  const json = (await res.json().catch(() => ({}))) as VercelDomainBody;
  return { ok: true, verified: json.verified !== false, verification: parseVerification(json) };
}

/** Asks Vercel to check its own TXT proof again. */
export async function verifyProjectDomain(cfg: VercelEnv, host: string, f: Fetch = fetch): Promise<boolean> {
  const res = await call(cfg, "POST", `/v9/projects/${cfg.projectId}/domains/${encodeURIComponent(host)}/verify`, null, f);
  if (!res.ok) return false;
  const json = (await res.json().catch(() => ({}))) as VercelDomainBody;
  return json.verified !== false;
}

interface VercelConfigBody {
  misconfigured?: boolean;
  recommendedIPv4?: Array<{ rank?: number; value?: string[] }>;
  recommendedCNAME?: Array<{ rank?: number; value?: string }>;
}

const rankOne = <T extends { rank?: number }>(list: T[] | undefined): T | undefined =>
  (list ?? []).find((x) => x.rank === 1) ?? (list ?? [])[0];

/** The record Vercel recommends: an A record for the apex, a CNAME for a subdomain such as www. */
export function parseConfig(host: string, apex: boolean, body: VercelConfigBody): { record: DnsRecord; misconfigured: boolean | null } {
  const record: DnsRecord = apex
    ? { type: "A", name: host, value: rankOne(body.recommendedIPv4)?.value?.[0] ?? null }
    : { type: "CNAME", name: host, value: (rankOne(body.recommendedCNAME)?.value ?? "").replace(/\.$/, "") || null };
  return { record, misconfigured: typeof body.misconfigured === "boolean" ? body.misconfigured : null };
}

export async function domainConfig(cfg: VercelEnv, host: string, apex: boolean, f: Fetch = fetch) {
  const res = await call(cfg, "GET", `/v6/domains/${encodeURIComponent(host)}/config`, null, f);
  if (!res.ok) return parseConfig(host, apex, {});
  return parseConfig(host, apex, (await res.json().catch(() => ({}))) as VercelConfigBody);
}

export async function removeProjectDomain(cfg: VercelEnv, host: string, f: Fetch = fetch): Promise<boolean> {
  const res = await call(cfg, "DELETE", `/v9/projects/${cfg.projectId}/domains/${encodeURIComponent(host)}`, null, f);
  return res.ok || res.status === 404;
}
