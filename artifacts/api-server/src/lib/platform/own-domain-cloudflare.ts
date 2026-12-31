/**
 * Cloudflare for SaaS custom hostnames for a store's own domain and its www pair (#415). The storefront runs on
 * Cloudflare Workers, so the owner's domain is added to the zone that serves it and the owner points both hosts
 * at one CNAME target. Certificates use HTTP validation, so the CNAME is the only record Cloudflare needs.
 * API shapes follow developers.cloudflare.com (custom hostnames); not checked against the live API yet.
 */
type Fetch = typeof fetch;

export interface DnsRecord {
  type: "A" | "CNAME" | "TXT";
  name: string;
  /** null when the value is not known yet. */
  value: string | null;
}

export interface CloudflareSaasEnv {
  token: string;
  zoneId: string;
  /** The host the owner's CNAME records point at, for example customers.satio.website. */
  cnameTarget: string;
}

/** Null until all three are set on the API host; the token never reaches the browser. */
export function cloudflareSaasEnv(env: Record<string, string | undefined>): CloudflareSaasEnv | null {
  const token = env.CF_SAAS_API_TOKEN?.trim();
  const zoneId = env.CF_SAAS_ZONE_ID?.trim();
  const cnameTarget = env.CF_SAAS_CNAME_TARGET?.trim().toLowerCase().replace(/\.$/, "");
  if (!token || !zoneId || !cnameTarget) return null;
  return { token, zoneId, cnameTarget };
}

export interface CustomHostname {
  id: string;
  hostname: string;
  status: string;
  ssl: { status: string } | null;
}

/** One host's step: DNS not seen yet, certificate being issued, active, or stuck (needs a new try). */
export type HostState = "waiting_for_dns" | "issuing_certificate" | "active" | "error";

const API = "https://api.cloudflare.com/client/v4";
const SSL = { method: "http", type: "dv", settings: { min_tls_version: "1.2" } };
const ERROR_STATUS = new Set(["blocked", "pending_blocked", "moved", "deleted", "pending_deletion", "test_blocked", "test_failed"]);
const ERROR_SSL = new Set(["expired", "deleted", "inactive", "pending_deletion"]);

interface Envelope<T> {
  success?: boolean;
  result?: T;
  errors?: Array<{ code?: number; message?: string }>;
}

async function call<T>(cfg: CloudflareSaasEnv, method: string, path: string, body: unknown, f: Fetch): Promise<{ ok: boolean; status: number; json: Envelope<T> }> {
  const res = await f(`${API}/zones/${encodeURIComponent(cfg.zoneId)}${path}`, {
    method,
    headers: { Authorization: `Bearer ${cfg.token}`, "Content-Type": "application/json" },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(8_000),
  });
  const json = (await res.json().catch(() => ({}))) as Envelope<T>;
  return { ok: res.ok && json.success !== false, status: res.status, json };
}

function toHostname(raw: unknown): CustomHostname | null {
  const r = raw as { id?: unknown; hostname?: unknown; status?: unknown; ssl?: { status?: unknown } | null } | null;
  if (!r || typeof r.id !== "string" || typeof r.hostname !== "string") return null;
  return {
    id: r.id,
    hostname: r.hostname.toLowerCase(),
    status: typeof r.status === "string" ? r.status : "pending",
    ssl: r.ssl && typeof r.ssl.status === "string" ? { status: r.ssl.status } : null,
  };
}

/** The custom hostname for `host`, or null when the zone has none. Throws when Cloudflare could not be asked. */
export async function findCustomHostname(cfg: CloudflareSaasEnv, host: string, f: Fetch = fetch): Promise<CustomHostname | null> {
  const r = await call<unknown[]>(cfg, "GET", `/custom_hostnames?hostname=${encodeURIComponent(host)}`, null, f);
  if (!r.ok) throw new Error(`cloudflare custom hostname read failed: ${r.status}`);
  const list = Array.isArray(r.json.result) ? r.json.result : [];
  return list.map(toHostname).find((h) => h?.hostname === host) ?? null;
}

/** Finds the host or creates it. Null when Cloudflare refused (no quota, bad token, a host another zone holds). */
export async function ensureCustomHostname(cfg: CloudflareSaasEnv, host: string, f: Fetch = fetch): Promise<CustomHostname | null> {
  const existing = await findCustomHostname(cfg, host, f).catch(() => null);
  if (existing) return existing;
  const r = await call<unknown>(cfg, "POST", "/custom_hostnames", { hostname: host, ssl: SSL }, f).catch(() => null);
  if (r?.ok) return toHostname(r.json.result);
  return null;
}

/** Asks Cloudflare to try the certificate again after a timeout (a PATCH with the same SSL settings). */
export async function retryCertificate(cfg: CloudflareSaasEnv, id: string, f: Fetch = fetch): Promise<boolean> {
  const r = await call<unknown>(cfg, "PATCH", `/custom_hostnames/${encodeURIComponent(id)}`, { ssl: SSL }, f);
  return r.ok;
}

/** Removes the host. A host the zone no longer has counts as removed. */
export async function removeCustomHostname(cfg: CloudflareSaasEnv, host: string, f: Fetch = fetch): Promise<boolean> {
  let found: CustomHostname | null;
  try {
    found = await findCustomHostname(cfg, host, f);
  } catch {
    return false;
  }
  if (!found) return true;
  const r = await call<unknown>(cfg, "DELETE", `/custom_hostnames/${encodeURIComponent(found.id)}`, null, f);
  return r.ok || r.status === 404;
}

/** The ssl status ends in `_timed_out` when Cloudflare stopped trying; Check then starts a new try. */
export const certificateTimedOut = (h: CustomHostname): boolean => (h.ssl?.status ?? "").endsWith("_timed_out");

export function hostState(h: CustomHostname): HostState {
  const ssl = h.ssl?.status ?? "initializing";
  if (ERROR_STATUS.has(h.status) || ERROR_SSL.has(ssl) || certificateTimedOut(h)) return "error";
  if (h.status === "active" && ssl === "active") return "active";
  // The hostname turns active once Cloudflare sees the CNAME; until then the certificate cannot be validated.
  if (h.status === "active") return "issuing_certificate";
  return "waiting_for_dns";
}

/** The pair is as far as its slower host: any error wins, then DNS, then the certificate. */
export function pairState(states: HostState[]): HostState {
  for (const s of ["error", "waiting_for_dns", "issuing_certificate"] as const) if (states.includes(s)) return s;
  return "active";
}

/**
 * Many registrars take no CNAME on the apex, so a working www is enough to go live on www (the owner forwards the apex
 * to it at the registrar). An apex that is only waiting for its certificate is not given up.
 */
export const wwwOnly = (apex: HostState, www: HostState): boolean =>
  www === "active" && (apex === "waiting_for_dns" || apex === "error");

/** Both the apex and www point at the one target; the apex needs CNAME flattening, ALIAS or ANAME at the owner's DNS. */
export const cnameRecords = (cfg: CloudflareSaasEnv, apex: string, www: string): DnsRecord[] => [
  { type: "CNAME", name: apex, value: cfg.cnameTarget },
  { type: "CNAME", name: www, value: cfg.cnameTarget },
];
