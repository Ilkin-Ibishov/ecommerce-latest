import { Router, type IRouter } from "express";
import { getAdminSupabase } from "../lib/supabase";
import { PLATFORM_SCOPE } from "../lib/service-scope";
import { loadPlanState } from "../lib/platform/plan-io";
import { reportRequestError } from "../lib/observability";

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

  const { data, error } = await (getAdminSupabase(PLATFORM_SCOPE) as any)
    .from("store_domains")
    .select("verified_at, stores!inner(id, slug, status)")
    .ilike("hostname", host)
    .maybeSingle();

  if (error) {
    req.log.error({ error }, "store-by-host lookup failed");
    reportRequestError(req, error, "store-by-host lookup failed");
    res.status(500).json({ error: "Lookup failed" });
    return;
  }
  if (!data || !data.verified_at || !data.stores) {
    res.status(404).json({ error: "Store not found" });
    return;
  }

  // Fetch plan pause state, primary canonical domain, and first hero image candidate concurrently.
  const admin = getAdminSupabase(data.stores.id) as any;
  const [planResult, primaryResult, bannerResult, featuredResult] = await Promise.all([
    loadPlanState(data.stores.id).catch((err) => {
      req.log.warn({ err }, "store-by-host plan read failed");
      return null;
    }),
    admin
      .from("store_domains")
      .select("hostname")
      .eq("store_id", data.stores.id)
      .eq("is_primary", true)
      .not("verified_at", "is", null)
      .maybeSingle(),
    admin
      .from("banners")
      .select("image_url")
      .eq("store_id", data.stores.id)
      .eq("active", true)
      .order("sort_order")
      .limit(1)
      .maybeSingle(),
    admin
      .from("products")
      .select("product_images(url, sort_order)")
      .eq("store_id", data.stores.id)
      .eq("is_featured", true)
      .eq("status", "active")
      .gt("price", 0)
      .order("sort_order")
      .limit(1)
      .maybeSingle(),
  ]);

  const pauseReason = planResult?.state === "paused" ? planResult.pause_reason : null;
  if (primaryResult?.error) req.log.warn({ err: primaryResult.error }, "store-by-host primary read failed");

  const bannerImg = typeof bannerResult?.data?.image_url === "string" && bannerResult.data.image_url ? bannerResult.data.image_url : null;
  const featuredImgs = Array.isArray(featuredResult?.data?.product_images) ? featuredResult.data.product_images : [];
  const sortedFeaturedImgs = [...featuredImgs].sort((a: any, b: any) => (a?.sort_order ?? 0) - (b?.sort_order ?? 0));
  const featuredImg = typeof sortedFeaturedImgs[0]?.url === "string" && sortedFeaturedImgs[0].url ? sortedFeaturedImgs[0].url : null;

  res.set("Cache-Control", "public, max-age=15, stale-while-revalidate=30");
  res.json({
    id: data.stores.id,
    slug: data.stores.slug,
    status: data.stores.status,
    paused: pauseReason !== null,
    pause_reason: pauseReason,
    primary_origin: `https://${primaryResult?.data?.hostname ?? host}`,
    hero_image_url: bannerImg ?? featuredImg ?? null,
  });
});

export default router;
