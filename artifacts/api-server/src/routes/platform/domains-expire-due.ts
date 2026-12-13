/**
 * POST /platform/domains/expire-due: daily platform job (X-Platform-Service-Token, like trials/expire-due).
 * Removes the own domain of every store whose Pro period ended more than CLAIM_GRACE_DAYS ago, so a
 * renewal that is waiting for the bank keeps the domain. The platform subdomain becomes primary again.
 * Platform maintenance, not store automation (bible §1). Design note s15-plans-and-trial §7.
 */
import { Router, type IRouter } from "express";
import { requireServiceCredential } from "../../middlewares/requireServiceCredential";
import { writePlatformAudit } from "../../lib/platform/audit";
import { sendInternalError } from "../../lib/db-error";
import { logger } from "../../lib/logger";
import { loadStorePlan } from "../../lib/platform/plan-io";
import { CLAIM_GRACE_DAYS, lastOwnDomainEnd, planState } from "../../lib/platform/plan-state";
import { listOwnDomains, removeOwnDomain } from "../../lib/platform/own-domain";

const router: IRouter = Router();
const MS_PER_DAY = 86_400_000;

/** True when the store has lost its own domain: not allowed now and the last Pro period is past the grace. */
export function domainExpired(allowed: boolean, lastEnd: string | null, now: Date): boolean {
  if (allowed) return false;
  if (!lastEnd) return true;
  return now.getTime() - new Date(lastEnd).getTime() > CLAIM_GRACE_DAYS * MS_PER_DAY;
}

router.post("/platform/domains/expire-due", requireServiceCredential, async (req, res): Promise<void> => {
  const now = new Date();
  try {
    const rows = await listOwnDomains();
    const removed: string[] = [];
    const failed: string[] = [];
    for (const row of rows) {
      const rec = await loadStorePlan(row.store_id);
      if (!rec) continue;
      const state = planState(rec.store, rec.invoices, now);
      if (!domainExpired(state.own_domain.allowed, lastOwnDomainEnd(rec.invoices, now), now)) continue;
      if (await removeOwnDomain(row)) {
        removed.push(row.hostname);
        try {
          writePlatformAudit({ action: "own_domain_expired", entity: "store_domain", entityId: row.id, storeId: row.store_id, changes: { hostname: row.hostname, source: "scheduler" } });
        } catch (err) {
          logger.warn({ err }, "domains expire-due: audit write failed");
        }
      } else {
        failed.push(row.hostname);
      }
    }
    req.log?.info?.({ event: "domains_expire_due_run", removed: removed.length, failed: failed.length }, "domains_expire_due_run");
    res.json({ data: { removed, failed } });
  } catch (err) {
    sendInternalError(req, res, { err }, "domains expire-due: run failed");
  }
});

export default router;
