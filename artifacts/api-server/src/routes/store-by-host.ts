import { Router, type IRouter } from "express";
import { getAdminSupabase } from "../lib/supabase";
import { loadPlanState } from "../lib/platform/plan-io";

const router: IRouter = Router();

const HOSTNAME = /^[a-z0-9]([a-z0-9.-]{0,251}[a-z0-9])?$/;

/**
 * GET /api/public/store-by-host?host=<hostname>
 * Public. Tells the storefront which store a hostname belongs to.
 * Returns only id, slug, status, whether the plan has paused the store (S15) and the store's primary origin
 * (for canonical links) of a verified domain; unknown hosts get 404.
 * This resolves the host only. It does not isolate data (see shared-multi-tenancy T2/T3).
 */
router.get("/public/store-by-host", async (req, res): Promise<void> => {
  const host = String(req.query.host ?? "").trim().toLowerCase();
  if (!HOSTNAME.test(host)) {
    res.status(400).json({ error: "Invalid host" });
    return;
  }

  const { data, error } = await (getAdminSupabase() as any)
    .from("store_domains")
    .select("verified_at, stores!inner(id, slug, status)")
    .ilike("hostname", host)
    .maybeSingle();

  if (error) {
    req.log.error({ error }, "store-by-host lookup failed");
    res.status(500).json({ error: "Lookup failed" });
    return;
  }
  if (!data || !data.verified_at || !data.stores) {
    res.status(404).json({ error: "Store not found" });
    return;
  }

  // The storefront shows the closed page for a paused store (bible §7). Unreadable plan: not paused.
  let pauseReason: string | null = null;
  try {
    const plan = await loadPlanState(data.stores.id);
    pauseReason = plan.state === "paused" ? plan.pause_reason : null;
  } catch (err) {
    req.log.warn({ err }, "store-by-host plan read failed");
  }

  // Canonical links point at the store's main domain (custom-domains design note item 5). Unreadable: this host.
  const { data: primary, error: primaryErr } = await (getAdminSupabase() as any)
    .from("store_domains")
    .select("hostname")
    .eq("store_id", data.stores.id)
    .eq("is_primary", true)
    .not("verified_at", "is", null)
    .maybeSingle();
  if (primaryErr) req.log.warn({ err: primaryErr }, "store-by-host primary read failed");

  res.json({
    id: data.stores.id,
    slug: data.stores.slug,
    status: data.stores.status,
    paused: pauseReason !== null,
    pause_reason: pauseReason,
    primary_origin: `https://${primary?.hostname ?? host}`,
  });
});

export default router;
