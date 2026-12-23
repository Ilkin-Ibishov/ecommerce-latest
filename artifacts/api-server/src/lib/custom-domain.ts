import { randomBytes } from "node:crypto";
import { promises as dns } from "node:dns";

/**
 * Custom store domains (design note multi-tenancy-t4-t5 §4b): validation and our TXT proof. Hosting (Cloudflare
 * custom hostnames) is in `platform/own-domain-cloudflare.ts` (#415).
 */

const FQDN = /^(?=.{4,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/;

/** Hosting providers' own addresses. `.vercel.app` stays until the legacy Vercel project is gone (#599). */
const RESERVED_SUFFIXES = [".workers.dev", ".pages.dev", ".vercel.app", ".up.railway.app"];

export type HostProblem = "invalid" | "platform_domain" | "reserved_host";

export function normalizeHostname(input: unknown): string {
  return typeof input === "string" ? input.trim().toLowerCase().replace(/\.$/, "") : "";
}

/** Returns null when the host may be attached as a custom domain. */
export function hostnameProblem(host: string, platformDomain?: string): HostProblem | null {
  if (!FQDN.test(host)) return "invalid";
  const pd = platformDomain?.trim().toLowerCase();
  if (pd && (host === pd || host.endsWith(`.${pd}`))) return "platform_domain";
  if (RESERVED_SUFFIXES.some((s) => host.endsWith(s))) return "reserved_host";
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
