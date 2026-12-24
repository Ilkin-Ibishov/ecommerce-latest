/**
 * Owner's own domain, Pro plan only (bible §1, design note s15-plans-and-trial §7, custom-domains):
 *   GET    /api/admin/domain        the domain, its DNS records and whether the plan allows it
 *   POST   /api/admin/domain        { hostname } starts it: our TXT proof record is returned
 *   POST   /api/admin/domain/check  the owner pressed "Check": TXT, then Cloudflare custom hostnames (#415)
 *   DELETE /api/admin/domain        takes it off; the platform subdomain is the primary host again
 * Nothing checks in the background: the owner presses Check again ("nothing runs by itself").
 */
import { Router, type IRouter, type Request, type Response } from "express";
import { AddOwnDomainBody } from "@workspace/api-zod";
import { requireAdmin } from "../../middlewares/requireAdmin";
import { storeIdOf } from "../../lib/store-scope";
import { config } from "../../lib/config";
import { sendInternalError } from "../../lib/db-error";
import { writeAudit } from "../../lib/audit";
import { checkTxt, hostnameProblem, newVerifyToken, normalizeHostname, txtRecordName } from "../../lib/custom-domain";
import { loadPlanState } from "../../lib/platform/plan-io";
import { apexOf, deleteOwnDomainRow, findOwnDomain, insertOwnDomain, makeOwnDomainPrimary, makeWwwPrimary, markTxtVerified, removeOwnDomain, wwwOf, type OwnDomainRow } from "../../lib/platform/own-domain";
import {
  certificateTimedOut, cloudflareSaasEnv, cnameRecords, ensureCustomHostname, hostState, pairState, retryCertificate, wwwOnly,
  type CloudflareSaasEnv, type CustomHostname, type DnsRecord, type HostState,
} from "../../lib/platform/own-domain-cloudflare";

const router: IRouter = Router();

/** What the last look saw for one record: found, not visible yet, or a problem; absent when nobody looked yet. */
type RecordState = "found" | "missing" | "error";
type ShownRecord = DnsRecord & { state?: RecordState };
interface Seen { txt?: RecordState; apex?: RecordState; www?: RecordState }

const cnameState = (h: HostState): RecordState => (h === "error" ? "error" : h === "waiting_for_dns" ? "missing" : "found");

/**
 * Our TXT proof, then the two CNAME records once hosting is set up, so the owner adds everything in one go.
 * An active domain has all three in place; a verified TXT is found whatever the last look was.
 */
function recordsOf(row: OwnDomainRow, cfg: CloudflareSaasEnv | null, seen: Seen = {}): ShownRecord[] {
  const all: RecordState | undefined = row.is_primary ? "found" : undefined;
  const wwwAll: RecordState | undefined = row.is_primary || row.companion?.is_primary ? "found" : undefined;
  const txt: ShownRecord = { type: "TXT", name: txtRecordName(row.hostname), value: row.verify_token, state: row.verified_at ? "found" : seen.txt };
  if (!cfg) return [txt];
  const [apex, www] = cnameRecords(cfg, row.hostname, wwwOf(row.hostname));
  return [txt, { ...apex, state: seen.apex ?? all }, { ...www, state: seen.www ?? wwwAll }];
}

/** The zone that serves the storefront (the CNAME target minus its first label); its hosts are not own domains. */
const saasZoneOf = (cfg: CloudflareSaasEnv | null): string | undefined => cfg?.cnameTarget.split(".").slice(1).join(".") || undefined;

/** The host customers land on: the apex, or www after the www fallback; null while neither is primary. */
const primaryHostOf = (row: OwnDomainRow): string | null =>
  row.is_primary ? row.hostname : row.companion?.is_primary ? wwwOf(row.hostname) : null;

const view = (row: OwnDomainRow | null) =>
  row && {
    hostname: row.hostname,
    www: wwwOf(row.hostname),
    txt_verified: !!row.verified_at,
    is_primary: primaryHostOf(row) !== null,
    primary_host: primaryHostOf(row),
  };

/**
 * `adding`: a new own domain needs a paid Pro period in force; a store made before plans existed only keeps
 * the one it already has (bible §1, audit finding 11).
 */
async function planAllows(req: Request, res: Response, adding = false): Promise<{ until: string | null } | null> {
  const state = await loadPlanState(storeIdOf(req));
  const allowed = adding ? state.own_domain.allowed && state.state !== "none" : state.own_domain.allowed;
  if (!allowed) {
    res.status(403).json({ error: "plan_required", reason: "own_domain_pro_only", plan: state.plan });
    return null;
  }
  return { until: state.own_domain.until };
}

router.get("/admin/domain", requireAdmin, async (req: Request, res: Response): Promise<void> => {
  try {
    const [state, row] = await Promise.all([loadPlanState(storeIdOf(req)), findOwnDomain(storeIdOf(req))]);
    const records = row ? recordsOf(row, cloudflareSaasEnv()) : [];
    // Reading never asks Cloudflare: only an active or a TXT-waiting domain has a status before the owner presses Check.
    const status = !row ? null : row.is_primary ? "active" : row.companion?.is_primary ? "active_www" : row.verified_at ? null : "waiting_for_txt";
    const can_add = state.own_domain.allowed && state.state !== "none";
    res.json({ data: { allowed: state.own_domain.allowed, can_add, until: state.own_domain.until, status, domain: view(row), records } });
  } catch (err) {
    sendInternalError(req, res, { err }, "admin domain: read failed");
  }
});

function audit(req: Request, action: string, details: Record<string, unknown>): void {
  writeAudit({ admin: req.admin!, req, actorId: req.user!.id, action, entityType: "own_domain", entityId: null, details: { label: details.hostname, ...details } });
}

router.post("/admin/domain", requireAdmin, async (req: Request, res: Response): Promise<void> => {
  try {
    if (!(await planAllows(req, res, true))) return;
    const parsed = AddOwnDomainBody.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: "invalid_hostname", reason: "invalid" });
      return;
    }
    const hostname = apexOf(normalizeHostname(parsed.data.hostname));
    const cfg = cloudflareSaasEnv();
    const problem = hostnameProblem(hostname, config.platformDomain) ?? hostnameProblem(hostname, saasZoneOf(cfg));
    if (problem) {
      res.status(400).json({ error: "invalid_hostname", reason: problem });
      return;
    }
    if (await findOwnDomain(storeIdOf(req))) {
      res.status(409).json({ error: "domain_exists" });
      return;
    }
    const row = await insertOwnDomain(storeIdOf(req), hostname, newVerifyToken());
    // Two adds at once: the first row stays, a later one is taken back (audit finding 12).
    const first = await findOwnDomain(storeIdOf(req));
    if (first && first.id !== row.id) {
      await deleteOwnDomainRow(row);
      res.status(409).json({ error: "domain_exists" });
      return;
    }
    // #653: the store's own domain is part of Kim nə etdi (add, live, remove).
    audit(req, "add_own_domain", { hostname });
    res.status(201).json({ data: { domain: view(row), records: recordsOf(row, cfg) } });
  } catch (err) {
    if ((err as { code?: string }).code === "23505") {
      res.status(409).json({ error: "hostname_taken" });
      return;
    }
    sendInternalError(req, res, { err }, "admin domain: add failed");
  }
});

router.post("/admin/domain/check", requireAdmin, async (req: Request, res: Response): Promise<void> => {
  try {
    if (!(await planAllows(req, res))) return;
    const row = await findOwnDomain(storeIdOf(req));
    if (!row) {
      res.status(404).json({ error: "no_domain" });
      return;
    }
    const cfg = cloudflareSaasEnv();
    if (!row.verified_at) {
      if (!(await checkTxt(row.hostname, row.verify_token ?? ""))) {
        res.json({ data: { status: "waiting_for_txt", domain: view(row), records: recordsOf(row, cfg, { txt: "missing" }) } });
        return;
      }
      await markTxtVerified(row, new Date());
      row.verified_at = new Date().toISOString();
    }
    const records = recordsOf(row, cfg);
    if (!cfg) {
      res.json({ data: { status: "hosting_not_configured", domain: view(row), records } });
      return;
    }
    const hosts = await Promise.all([ensureCustomHostname(cfg, row.hostname), ensureCustomHostname(cfg, wwwOf(row.hostname))]);
    if (hosts.some((h) => !h)) {
      req.log.warn({ hostname: row.hostname }, "admin domain: cloudflare refused the custom hostname");
      res.json({ data: { status: "hosting_add_failed", domain: view(row), records } });
      return;
    }
    const pair = hosts.filter((h): h is CustomHostname => h !== null);
    // Cloudflare stops trying a certificate after a while; pressing Check starts a new try (nothing runs by itself).
    await Promise.all(pair.filter(certificateTimedOut).map((h) => retryCertificate(cfg, h.id)));
    // Both hosts were given to the owner, so both must be active before the domain is called active (finding 10).
    const [apexState, wwwState] = pair.map(hostState);
    const state = pairState([apexState, wwwState]);
    const seen = recordsOf(row, cfg, { apex: cnameState(apexState), www: cnameState(wwwState) });
    const wwwFallback = wwwOnly(apexState, wwwState);
    if (state !== "active" && !wwwFallback) {
      res.json({ data: { status: state === "error" ? "hosting_error" : state, domain: view(row), records: seen } });
      return;
    }
    const before = primaryHostOf(row);
    if (wwwFallback) {
      await makeWwwPrimary(row, new Date());
      row.is_primary = false;
      row.companion = { id: row.companion?.id ?? "", is_primary: true };
    } else {
      await makeOwnDomainPrimary(row);
      row.is_primary = true;
      row.companion = null;
    }
    const after = primaryHostOf(row);
    if (before !== after) audit(req, "activate_own_domain", { hostname: after });
    res.json({ data: { status: wwwFallback ? "active_www" : "active", domain: view(row), records: seen } });
  } catch (err) {
    sendInternalError(req, res, { err }, "admin domain: check failed");
  }
});

router.delete("/admin/domain", requireAdmin, async (req: Request, res: Response): Promise<void> => {
  try {
    const row = await findOwnDomain(storeIdOf(req));
    if (!row) {
      res.status(404).json({ error: "no_domain" });
      return;
    }
    if (!(await removeOwnDomain(row))) {
      res.status(502).json({ error: "hosting_remove_failed" });
      return;
    }
    audit(req, "remove_own_domain", { hostname: row.hostname });
    res.json({ data: { removed: row.hostname } });
  } catch (err) {
    sendInternalError(req, res, { err }, "admin domain: remove failed");
  }
});

export default router;
