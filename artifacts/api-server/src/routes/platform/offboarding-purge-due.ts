/**
 * POST /platform/offboarding/purge-due: scheduler endpoint (X-Platform-Service-Token, like metrics/poll).
 * Purges every store whose 30-day retention has ended and that is linked to a shared store. One failing store does not stop the rest.
 * Design note: store-deletion-retention.
 */
import { Router, type IRouter } from "express";
import { requireServiceCredential } from "../../middlewares/requireServiceCredential";
import { getControlPlaneSupabase } from "../../lib/control-plane-supabase";
import { resolveControlPlaneEnv } from "../../lib/env";
import { writePlatformAudit } from "../../lib/platform/audit";
import { purgeSharedStore } from "../../lib/platform/purge-store";
import { markStorePurged } from "../../lib/platform/purge-records";
import { sendInternalError } from "../../lib/db-error";

const router: IRouter = Router();

router.post("/platform/offboarding/purge-due", requireServiceCredential, async (req, res): Promise<void> => {
  const { url, serviceKey } = resolveControlPlaneEnv(process.env);
  if (!url || !serviceKey) {
    req.log?.warn?.("purge-due: control plane is not configured (CONTROL_PLANE_SUPABASE_URL / _SERVICE_KEY missing)");
    res.status(503).json({ error: "Control plane is not configured" });
    return;
  }

  const cp = getControlPlaneSupabase();
  const now = new Date();
  const { data: due, error } = await cp
    .from("store_offboarding")
    .select("store_id")
    .eq("purged", false)
    .lte("retention_ends_at", now.toISOString());
  if (error) {
    sendInternalError(req, res, { err: error }, "purge-due: failed to list expired offboardings");
    return;
  }

  const result = { purged: [] as string[], failed: [] as string[], skipped: 0 };
  for (const row of due ?? []) {
    const { data: store, error: storeErr } = await cp
      .from("stores")
      .select("id, shared_store_id")
      .eq("id", row.store_id)
      .maybeSingle();
    if (storeErr) {
      req.log?.error?.({ err: storeErr, storeId: row.store_id }, "purge-due: store lookup failed");
      result.failed.push(row.store_id);
      continue;
    }
    if (!store?.shared_store_id) { result.skipped++; continue; }
    try {
      const summary = await purgeSharedStore(store.shared_store_id);
      const markError = await markStorePurged(cp, row.store_id, now);
      if (markError) throw markError;
      writePlatformAudit({
        action: "offboard_purge",
        entity: "store",
        entityId: row.store_id,
        storeId: row.store_id,
        changes: { source: "scheduler", rows_deleted: summary.tables, storage_objects: summary.storageObjectsRemoved, auth_users: summary.authUsersRemoved },
      });
      req.log?.info?.({ event: "store_purged", store_id: row.store_id }, "store_purged");
      result.purged.push(row.store_id);
    } catch (err) {
      req.log?.error?.({ err, storeId: row.store_id }, "purge-due: store purge failed");
      result.failed.push(row.store_id);
    }
  }
  req.log?.info?.({ event: "purge_due_run", purged: result.purged.length, failed: result.failed.length, skipped: result.skipped }, "purge_due_run");
  res.json({ data: result });
});

export default router;
