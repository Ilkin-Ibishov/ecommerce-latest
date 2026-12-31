import { UUID_RE as UUID } from "../../lib/param";
/**
 * Custom domains for shared-DB stores (design note multi-tenancy-t4-t5 §4b).
 * Super-admin only for now: store admins are not store-scoped until T2/T3. The ids here are
 * `stores.id` of the shared database, not control-plane ids.
 */
import { Router, type IRouter } from "express";
import { AddStoreDomainBody } from "@workspace/api-zod";
import { requireSuperAdmin } from "../../middlewares/requireSuperAdmin";
import { getAdminSupabase } from "../../lib/supabase";
import { PLATFORM_SCOPE } from "../../lib/service-scope";
import { checkTxt, hostnameProblem, newVerifyToken, normalizeHostname, txtRecordName } from "../../lib/custom-domain";
import { ensureCustomHostname, hostState, removeCustomHostname } from "../../lib/platform/own-domain-cloudflare";
import { clearStoreOriginCache } from "../../lib/store-origins";
import { invalidateStoreHostCache } from "../../lib/store-host-cache";
import { config } from "../../lib/config";
import { reportRequestError } from "../../lib/observability";

const router: IRouter = Router();
const db = () => getAdminSupabase(PLATFORM_SCOPE) as any;
const str = (v: unknown) => (Array.isArray(v) ? v[0] : v) as string;

router.get("/platform/store-domains", requireSuperAdmin, async (req, res): Promise<void> => {
  const storeId = String(req.query.store_id ?? "");
  if (!UUID.test(storeId)) { res.status(400).json({ error: "Invalid store_id" }); return; }
  const { data, error } = await db().from("store_domains")
    .select("id, hostname, is_primary, verified_at, verify_token").eq("store_id", storeId).order("created_at");
  if (error) {
    reportRequestError(req, error, "Store domains lookup failed");
    res.status(500).json({ error: "Lookup failed" });
    return;
  }
  res.json((data ?? []).map((d: any) => ({ ...d, txt_name: d.verify_token ? txtRecordName(d.hostname) : null })));
});

router.post("/platform/store-domains", requireSuperAdmin, async (req, res): Promise<void> => {
  const parsed = AddStoreDomainBody.safeParse(req.body);
  if (!parsed.success) {
    const badHost = parsed.error.issues.some((i) => i.path[0] === "hostname" || i.path.length === 0);
    res.status(400).json({ error: "Invalid input", reason: badHost ? "invalid" : "store_id" });
    return;
  }
  const storeId = parsed.data.store_id;
  const hostname = normalizeHostname(parsed.data.hostname);
  const problem = hostnameProblem(hostname, config.platformDomain);
  if (!UUID.test(storeId) || problem) { res.status(400).json({ error: "Invalid input", reason: problem ?? "store_id" }); return; }
  const { data: store } = await db().from("stores").select("id").eq("id", storeId).maybeSingle();
  if (!store) { res.status(404).json({ error: "Store not found" }); return; }
  const token = newVerifyToken();
  const { data, error } = await db().from("store_domains")
    .insert({ store_id: storeId, hostname, is_primary: false, verified_at: null, verify_token: token })
    .select("id").single();
  if (error?.code === "23505") { res.status(409).json({ error: "Hostname already used" }); return; }
  if (error || !data) {
    reportRequestError(req, error ?? new Error("Insert store domain returned no data"), "Failed to add store domain");
    res.status(500).json({ error: "Failed" });
    return;
  }
  res.status(201).json({ id: data.id, hostname, txt_name: txtRecordName(hostname), txt_value: token });
});

router.post("/platform/store-domains/:id/verify", requireSuperAdmin, async (req, res): Promise<void> => {
  const id = str(req.params.id);
  if (!UUID.test(id)) { res.status(400).json({ error: "Invalid id" }); return; }
  const { data: row } = await db().from("store_domains").select("id, store_id, hostname, verified_at, verify_token").eq("id", id).maybeSingle();
  if (!row?.verify_token) { res.status(404).json({ error: "Domain not found" }); return; }
  if (!row.verified_at) {
    if (!(await checkTxt(row.hostname, row.verify_token))) { res.json({ verified: false, reason: "txt_missing" }); return; }
    const { error } = await db().from("store_domains").update({ verified_at: new Date().toISOString() }).eq("id", id);
    if (error) {
      reportRequestError(req, error, "Failed to verify store domain");
      res.status(500).json({ error: "Failed" });
      return;
    }
    clearStoreOriginCache();
    invalidateStoreHostCache(row.store_id);
  }
  const cfg = config.cloudflareSaas;
  if (!cfg) { res.json({ verified: true, hosting: "not_configured" }); return; }
  const added = await ensureCustomHostname(cfg, row.hostname);
  if (!added) { res.json({ verified: true, hosting: "add_failed" }); return; }
  res.json({ verified: true, hosting: hostState(added) === "active" ? "active" : "waiting_for_dns" });
});

router.post("/platform/store-domains/:id/primary", requireSuperAdmin, async (req, res): Promise<void> => {
  const id = str(req.params.id);
  if (!UUID.test(id)) { res.status(400).json({ error: "Invalid id" }); return; }
  const { data: row } = await db().from("store_domains").select("id, store_id, verified_at").eq("id", id).maybeSingle();
  if (!row) { res.status(404).json({ error: "Domain not found" }); return; }
  if (!row.verified_at) { res.status(409).json({ error: "Domain not verified" }); return; }
  // Clear the old primary first so the one-primary-per-store index is never violated.
  await db().from("store_domains").update({ is_primary: false }).eq("store_id", row.store_id).eq("is_primary", true);
  const { error } = await db().from("store_domains").update({ is_primary: true }).eq("id", id);
  if (error) {
    reportRequestError(req, error, "Failed to set primary store domain");
    res.status(500).json({ error: "Failed" });
    return;
  }
  res.json({ success: true });
});

router.delete("/platform/store-domains/:id", requireSuperAdmin, async (req, res): Promise<void> => {
  const id = str(req.params.id);
  if (!UUID.test(id)) { res.status(400).json({ error: "Invalid id" }); return; }
  const { data: row } = await db().from("store_domains").select("id, store_id, hostname, is_primary, verify_token").eq("id", id).maybeSingle();
  if (!row) { res.status(404).json({ error: "Domain not found" }); return; }
  if (row.is_primary || !row.verify_token) { res.status(409).json({ error: "Primary or platform domain cannot be removed" }); return; }
  const cfg = config.cloudflareSaas;
  if (cfg && !(await removeCustomHostname(cfg, row.hostname))) { res.status(502).json({ error: "Hosting removal failed" }); return; }
  await db().from("store_domains").delete().eq("id", id);
  clearStoreOriginCache();
  invalidateStoreHostCache(row.store_id);
  res.json({ success: true });
});

export default router;
