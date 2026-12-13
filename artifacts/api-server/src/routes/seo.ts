import { Router, type IRouter } from "express";
import { getAdminSupabase } from "../lib/supabase";
import { buildRobots, buildSitemap } from "../lib/seo";
import { visibleCategoryIds } from "../lib/category-visibility";

const router: IRouter = Router();
const HOSTNAME = /^[a-z0-9]([a-z0-9.-]{0,251}[a-z0-9])?$/;
const LIMIT = 5000;

interface ResolvedStore {
  storeId: string;
  origin: string;
}

/** Host (query `host`, else request host) to an active store and its primary verified origin. */
async function resolve(req: { query: Record<string, unknown>; headers: Record<string, unknown>; hostname: string }): Promise<ResolvedStore | null> {
  const raw = String(req.query.host ?? req.headers["x-forwarded-host"] ?? req.hostname ?? "");
  const host = raw.split(",")[0].trim().toLowerCase();
  if (!HOSTNAME.test(host)) return null;
  const admin = getAdminSupabase() as any;
  const { data } = await admin
    .from("store_domains")
    .select("store_id, verified_at, stores!inner(status)")
    .ilike("hostname", host)
    .maybeSingle();
  if (!data?.verified_at || data.stores?.status !== "active") return null;
  const { data: primary } = await admin
    .from("store_domains")
    .select("hostname")
    .eq("store_id", data.store_id)
    .eq("is_primary", true)
    .not("verified_at", "is", null)
    .maybeSingle();
  return { storeId: data.store_id, origin: `https://${primary?.hostname ?? host}` };
}

/** GET /api/public/seo/robots?host=<hostname>. Unknown or inactive stores are disallowed. */
router.get("/public/seo/robots", async (req, res): Promise<void> => {
  const store = await resolve(req);
  res.type("text/plain").set("Cache-Control", "public, max-age=300").send(buildRobots(store?.origin ?? null));
});

/** GET /api/public/seo/sitemap?host=<hostname>. 404 for unknown or inactive stores. */
router.get("/public/seo/sitemap", async (req, res): Promise<void> => {
  const store = await resolve(req);
  if (!store) {
    res.status(404).type("text/plain").send("Not found");
    return;
  }
  const admin = getAdminSupabase() as any;
  const slugs = async (table: string, filter?: (q: any) => any): Promise<string[]> => {
    let q = admin.from(table).select("slug").eq("store_id", store.storeId);
    if (filter) q = filter(q);
    const { data, error } = await q.order("slug").limit(LIMIT);
    if (error) throw error;
    return (data ?? []).map((r: { slug: string }) => r.slug).filter(Boolean);
  };
  // S12 rule 5: a hidden category, or a subcategory of a hidden main category, is not in the sitemap.
  const visibleCategorySlugs = async (): Promise<string[]> => {
    const { data, error } = await admin
      .from("categories")
      .select("id, slug, parent_id, is_active")
      .eq("store_id", store.storeId)
      .order("slug")
      .limit(LIMIT);
    if (error) throw error;
    const rows = (data ?? []) as Array<{ id: string; slug: string; parent_id: string | null; is_active: boolean }>;
    const visible = visibleCategoryIds(rows);
    return rows.filter((r) => visible.has(r.id)).map((r) => r.slug);
  };
  try {
    const [productSlugs, categorySlugs, pageSlugs] = await Promise.all([
      slugs("products", (q) => q.gt("price", 0)),
      visibleCategorySlugs(),
      slugs("pages", (q) => q.eq("published", true)),
    ]);
    res
      .type("application/xml")
      .set("Cache-Control", "public, max-age=300")
      .send(buildSitemap({ origin: store.origin, productSlugs, categorySlugs, pageSlugs }));
  } catch (error) {
    req.log.error({ error }, "sitemap build failed");
    res.status(500).type("text/plain").send("Error");
  }
});

export default router;
