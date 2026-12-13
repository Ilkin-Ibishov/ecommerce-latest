/**
 * Owner's own domain, Pro plan only (bible §1, design note s15-plans-and-trial §7, custom-domains):
 *   GET    /api/admin/domain        the domain, its DNS records and whether the plan allows it
 *   POST   /api/admin/domain        { hostname } starts it: our TXT proof record is returned
 *   POST   /api/admin/domain/check  the owner pressed "Check": TXT, then Vercel, then DNS
 *   DELETE /api/admin/domain        takes it off; the platform subdomain is the primary host again
 * Nothing checks in the background: the owner presses Check again ("nothing runs by itself").
 */
import { Router, type IRouter, type Request, type Response } from "express";
import { AddOwnDomainBody } from "@workspace/api-zod";
import { requireAdmin } from "../../middlewares/requireAdmin";
import { storeIdOf } from "../../lib/store-scope";
import { config } from "../../lib/config";
import { sendInternalError } from "../../lib/db-error";
import { checkTxt, hostnameProblem, newVerifyToken, normalizeHostname, txtRecordName, vercelEnv } from "../../lib/custom-domain";
import { loadPlanState } from "../../lib/platform/plan-io";
import { apexOf, deleteOwnDomainRow, findOwnDomain, insertOwnDomain, makeOwnDomainPrimary, markTxtVerified, removeOwnDomain, wwwOf, type OwnDomainRow } from "../../lib/platform/own-domain";
import { addProjectDomain, domainConfig, verifyProjectDomain, type DnsRecord } from "../../lib/platform/own-domain-vercel";

const router: IRouter = Router();

const txtRecord = (row: OwnDomainRow): DnsRecord => ({ type: "TXT", name: txtRecordName(row.hostname), value: row.verify_token });

const view = (row: OwnDomainRow | null) =>
  row && { hostname: row.hostname, www: wwwOf(row.hostname), txt_verified: !!row.verified_at, is_primary: row.is_primary };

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
    res.json({ data: { allowed: state.own_domain.allowed, until: state.own_domain.until, domain: view(row), records: row ? [txtRecord(row)] : [] } });
  } catch (err) {
    sendInternalError(req, res, { err }, "admin domain: read failed");
  }
});

router.post("/admin/domain", requireAdmin, async (req: Request, res: Response): Promise<void> => {
  try {
    if (!(await planAllows(req, res, true))) return;
    const parsed = AddOwnDomainBody.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: "invalid_hostname", reason: "invalid" });
      return;
    }
    const hostname = apexOf(normalizeHostname(parsed.data.hostname));
    const problem = hostnameProblem(hostname, config.platformDomain);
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
    res.status(201).json({ data: { domain: view(row), records: [txtRecord(row)] } });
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
    const records: DnsRecord[] = [txtRecord(row)];
    if (!row.verified_at) {
      if (!(await checkTxt(row.hostname, row.verify_token ?? ""))) {
        res.json({ data: { status: "waiting_for_txt", domain: view(row), records } });
        return;
      }
      await markTxtVerified(row, new Date());
      row.verified_at = new Date().toISOString();
    }
    const cfg = vercelEnv();
    if (!cfg) {
      res.json({ data: { status: "hosting_not_configured", domain: view(row), records } });
      return;
    }
    const www = wwwOf(row.hostname);
    const [apexAdd, wwwAdd] = await Promise.all([addProjectDomain(cfg, row.hostname, null), addProjectDomain(cfg, www, row.hostname)]);
    if (!apexAdd.ok || !wwwAdd.ok) {
      res.json({ data: { status: "hosting_add_failed", domain: view(row), records } });
      return;
    }
    const [apexCfg, wwwCfg] = await Promise.all([domainConfig(cfg, row.hostname, true), domainConfig(cfg, www, false)]);
    records.push(apexCfg.record, wwwCfg.record);
    if (!apexAdd.verified && !(await verifyProjectDomain(cfg, row.hostname))) {
      records.push(...apexAdd.verification);
      res.json({ data: { status: "needs_hosting_txt", domain: view(row), records } });
      return;
    }
    // Both records were given to the owner, so both must be in place before the domain is called active (finding 10).
    if (apexCfg.misconfigured !== false || wwwCfg.misconfigured !== false) {
      res.json({ data: { status: "waiting_for_dns", domain: view(row), records } });
      return;
    }
    await makeOwnDomainPrimary(row);
    row.is_primary = true;
    res.json({ data: { status: "active", domain: view(row), records } });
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
    res.json({ data: { removed: row.hostname } });
  } catch (err) {
    sendInternalError(req, res, { err }, "admin domain: remove failed");
  }
});

export default router;
