import { randomBytes } from "node:crypto";
import { promises as dns } from "node:dns";

/** Custom store domains (design note multi-tenancy-t4-t5 §4b): validation, TXT proof, Vercel project domains. */

const FQDN = /^(?=.{4,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/;

export type HostProblem = "invalid" | "platform_domain" | "reserved_host";

export function normalizeHostname(input: unknown): string {
  return typeof input === "string" ? input.trim().toLowerCase().replace(/\.$/, "") : "";
}

/** Returns null when the host may be attached as a custom domain. */
export function hostnameProblem(host: string, platformDomain?: string): HostProblem | null {
  if (!FQDN.test(host)) return "invalid";
  const pd = platformDomain?.trim().toLowerCase();
  if (pd && (host === pd || host.endsWith(`.${pd}`))) return "platform_domain";
  if (host.endsWith(".vercel.app") || host.endsWith(".up.railway.app")) return "reserved_host";
  return null;
}

export const newVerifyToken = (): string => randomBytes(16).toString("hex");
export const txtRecordName = (host: string): string => `_shop-verify.${host}`;

type ResolveTxt = (name: string) => Promise<string[][]>;

/** True when the TXT record at `_shop-verify.<host>` holds the token. DNS errors count as "not yet". */
export async function checkTxt(host: string, token: string, resolve: ResolveTxt = dns.resolveTxt): Promise<boolean> {
  try {
    const rows = await resolve(txtRecordName(host));
    return rows.some((chunks) => chunks.join("") === token);
  } catch {
    return false;
  }
}

export interface VercelEnv {
  token: string;
  projectId: string;
  teamId?: string;
}

export function vercelEnv(env: NodeJS.ProcessEnv = process.env): VercelEnv | null {
  if (!env.VERCEL_TOKEN || !env.VERCEL_PROJECT_ID) return null;
  return { token: env.VERCEL_TOKEN, projectId: env.VERCEL_PROJECT_ID, teamId: env.VERCEL_TEAM_ID };
}

type Fetch = typeof fetch;

async function vercel(cfg: VercelEnv, method: string, path: string, body: unknown, f: Fetch): Promise<Response> {
  const qs = cfg.teamId ? `?teamId=${encodeURIComponent(cfg.teamId)}` : "";
  return f(`https://api.vercel.com${path}${qs}`, {
    method,
    headers: { Authorization: `Bearer ${cfg.token}`, "Content-Type": "application/json" },
    body: body ? JSON.stringify(body) : undefined,
  });
}

/** Adds the domain to the store's Vercel project. Already-on-this-project (409) counts as success. */
export async function vercelAddDomain(cfg: VercelEnv, host: string, f: Fetch = fetch): Promise<boolean> {
  const res = await vercel(cfg, "POST", `/v10/projects/${cfg.projectId}/domains`, { name: host }, f);
  if (res.ok) return true;
  if (res.status === 409) {
    const body = (await res.json().catch(() => ({}))) as { error?: { code?: string } };
    return body.error?.code === "domain_already_in_project";
  }
  return false;
}

/** `misconfigured` is true until the owner's DNS points at Vercel; null when Vercel could not be asked. */
export async function vercelMisconfigured(cfg: VercelEnv, host: string, f: Fetch = fetch): Promise<boolean | null> {
  const res = await vercel(cfg, "GET", `/v6/domains/${encodeURIComponent(host)}/config`, null, f);
  if (!res.ok) return null;
  const body = (await res.json()) as { misconfigured?: boolean };
  return body.misconfigured ?? null;
}

export async function vercelRemoveDomain(cfg: VercelEnv, host: string, f: Fetch = fetch): Promise<boolean> {
  const res = await vercel(cfg, "DELETE", `/v9/projects/${cfg.projectId}/domains/${encodeURIComponent(host)}`, null, f);
  return res.ok || res.status === 404;
}
