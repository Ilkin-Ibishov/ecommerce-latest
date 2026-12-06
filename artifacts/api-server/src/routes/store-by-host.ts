import { Router, type IRouter } from "express";
import { getAdminSupabase } from "../lib/supabase";

const router: IRouter = Router();

const HOSTNAME = /^[a-z0-9]([a-z0-9.-]{0,251}[a-z0-9])?$/;

/**
 * GET /api/public/store-by-host?host=<hostname>
 * Public. Tells the storefront which store a hostname belongs to.
 * Returns only id, slug and status of a verified domain; unknown hosts get 404.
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

  res.json({ id: data.stores.id, slug: data.stores.slug, status: data.stores.status });
});

export default router;
