import { Router, type IRouter } from "express";
import { getAdminSupabase } from "../lib/supabase";
import { PLATFORM_SCOPE } from "../lib/service-scope";
import { buildRobots, buildSitemap } from "../lib/seo";
import { storePrimaryOrigin } from "../lib/store-origins";
import { buildFallbackIconSvg, buildStoreManifest, hslToHex, pickStoreIconUrl, pickStoreName } from "../lib/pwa-manifest";
import { resolveStoreIconPng } from "../lib/pwa-icon-png";
import { visibleCategoryIds } from "../lib/category-visibility";
import { reportRequestError } from "../lib/observability";

const router: IRouter = Router();
const HOSTNAME = /^[a-z0-9]([a-z0-9.-]{0,251}[a-z0-9])?$/;
const LIMIT = 5000;

interface ResolvedStore {
  storeId: string;
  origin: string;
  slug: string;
}

/** Host (query `host`, else request host) to an active store and its primary verified origin. */
async function resolve(req: { query: Record<string, unknown>; headers: Record<string, unknown>; hostname: string }): Promise<ResolvedStore | null> {
  const raw = String(req.query.host ?? req.headers["x-forwarded-host"] ?? req.hostname ?? "");
  const host = raw.split(",")[0].trim().toLowerCase();
  if (!HOSTNAME.test(host)) return null;
  const admin = getAdminSupabase(PLATFORM_SCOPE) as any;
  const { data } = await admin
    .from("store_domains")
    .select("store_id, verified_at, stores!inner(slug, status)")
    .ilike("hostname", host)
    .maybeSingle();
  if (!data?.verified_at || data.stores?.status !== "active") return null;
  const origin = (await storePrimaryOrigin(data.store_id)) ?? `https://${host}`;
  return { storeId: data.store_id, origin, slug: data.stores.slug ?? "" };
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
  const admin = getAdminSupabase(store.storeId) as any;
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
      slugs("products", (q) => q.eq("status", "active").gt("price", 0)),
      visibleCategorySlugs(),
      slugs("pages", (q) => q.eq("published", true)),
    ]);
    res
      .type("application/xml")
      .set("Cache-Control", "public, max-age=300")
      .send(buildSitemap({ origin: store.origin, productSlugs, categorySlugs, pageSlugs }));
  } catch (error) {
    req.log.error({ error }, "sitemap build failed");
    reportRequestError(req, error, "Sitemap build failed");
    res.status(500).type("text/plain").send("Error");
  }
});

async function resolveBranding(req: { query: Record<string, unknown>; headers: Record<string, unknown>; hostname: string }) {
  const store = await resolve(req);
  if (!store) return null;
  const admin = getAdminSupabase(store.storeId) as any;
  const { data: settings } = await admin
    .from("site_settings")
    .select("store_name, logo_url, favicon_url, colors")
    .eq("store_id", store.storeId)
    .maybeSingle();
  const colors = settings?.colors as Record<string, string> | null | undefined;
  const logoUrl = typeof settings?.logo_url === "string" ? settings.logo_url : null;
  const faviconUrl = typeof settings?.favicon_url === "string" ? settings.favicon_url : null;
  return {
    storeId: store.storeId,
    name: pickStoreName(settings?.store_name as Record<string, string> | null | undefined, store.slug),
    logoUrl,
    faviconUrl,
    iconUrl: pickStoreIconUrl({ faviconUrl, logoUrl }),
    themeColor: hslToHex(colors?.primary),
  };
}

const ALLOWED_ICON_SIZES = new Set([180, 192, 512]);

/** GET /api/public/pwa/manifest?host=<hostname> — per-host web app manifest (#406). */
router.get("/public/pwa/manifest", async (req, res): Promise<void> => {
  const branding = await resolveBranding(req);
  if (!branding) {
    res.status(404).json({ error: "Store not found" });
    return;
  }
  res
    .set("Content-Type", "application/manifest+json; charset=utf-8")
    .set("Cross-Origin-Resource-Policy", "cross-origin")
    .set("Cache-Control", "public, max-age=300")
    .send(JSON.stringify(buildStoreManifest(branding)));
});

/** GET /api/public/pwa/icon.png?host=<hostname>&size=180|192|512&maskable=0|1&opaque=0|1 — per-host PNG app icon. */
router.get("/public/pwa/icon.png", async (req, res): Promise<void> => {
  const branding = await resolveBranding(req);
  if (!branding) {
    res.status(404).type("text/plain").send("Not found");
    return;
  }
  const requestedSize = Number(req.query.size);
  const size = ALLOWED_ICON_SIZES.has(requestedSize) ? requestedSize : 192;
  const maskable = req.query.maskable === "1";
  const opaque = maskable || req.query.opaque === "1";
  const png = await resolveStoreIconPng({
    storeId: branding.storeId,
    name: branding.name,
    iconUrl: branding.iconUrl,
    themeColor: branding.themeColor,
    size,
    maskable,
    opaque,
  });
  res
    .type("image/png")
    .set("Cross-Origin-Resource-Policy", "cross-origin")
    .set("Cache-Control", "public, max-age=300")
    .send(png);
});

/** GET /api/public/pwa/icon.svg?host=<hostname>&maskable=0|1 — generated fallback shop icon (#406). */
router.get("/public/pwa/icon.svg", async (req, res): Promise<void> => {
  const branding = await resolveBranding(req);
  if (!branding) {
    res.status(404).type("text/plain").send("Not found");
    return;
  }
  const svg = buildFallbackIconSvg({
    name: branding.name,
    themeColor: branding.themeColor,
    maskable: req.query.maskable === "1",
  });
  res
    .type("image/svg+xml")
    .set("Cross-Origin-Resource-Policy", "cross-origin")
    .set("Cache-Control", "public, max-age=300")
    .send(svg);
});

export default router;
