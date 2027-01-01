/**
 * POST /platform/trials/expire-due: scheduler endpoint (X-Platform-Service-Token, like offboarding/purge-due).
 * Flags every store whose trial has ended and that is not flagged yet. No lockout. Design note: seller-trial-tracking.
 */
import { Router, type IRouter } from "express";
import { requireServiceCredential } from "../../middlewares/requireServiceCredential";
import { getAdminSupabase } from "../../lib/supabase";
import { PLATFORM_SCOPE } from "../../lib/service-scope";
import { writePlatformAudit } from "../../lib/platform/audit";
import { sendInternalError } from "../../lib/db-error";

const router: IRouter = Router();

router.post("/platform/trials/expire-due", requireServiceCredential, async (req, res): Promise<void> => {
  const nowIso = new Date().toISOString();
  const { data, error } = await getAdminSupabase(PLATFORM_SCOPE)
    .from("stores")
    .update({ trial_expired_at: nowIso })
    .lte("trial_ends_at", nowIso)
    .is("trial_expired_at", null)
    .select("id");
  if (error) {
    sendInternalError(req, res, { err: error }, "expire-due: failed to flag expired trials");
    return;
  }
  const ids = (data ?? []).map((r) => r.id as string);
  for (const id of ids) {
    writePlatformAudit({ action: "trial_expired", entity: "store", entityId: id, storeId: id, changes: { source: "scheduler" } });
  }
  req.log?.info?.({ event: "trials_expire_due_run", expired: ids.length }, "trials_expire_due_run");
  res.json({ data: { expired: ids } });
});

export default router;
