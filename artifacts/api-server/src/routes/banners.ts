import { Router } from "express";
import { storeDb } from "../lib/store-db";
import { platformStatus } from "../middlewares/platformStatus";
import { isSafeBannerUrl, hasLocalePrefix } from "@workspace/common";
import { sendDbError } from "../lib/db-error";

const router = Router();

/**
 * Normalizes stored `cta_url` for the storefront HeroCarousel (`/${locale}/${path}`
 * for locale-less relative paths, while preserving explicit `/${locale}/...` paths).
 * Rejects any unsafe URLs as defense-in-depth.
 */
export function formatStorefrontCtaUrl(ctaUrl: string | null | undefined): string | null {
  if (!ctaUrl || !isSafeBannerUrl(ctaUrl)) return null;
  const trimmed = ctaUrl.trim();
  if (!trimmed) return null;
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  if (trimmed === "/") return "/";
  if (hasLocalePrefix(trimmed)) return trimmed;
  return trimmed.replace(/^\/+/, "");
}

router.get("/banners", platformStatus("storefront_read"), async (req, res) => {
  const admin = storeDb(req);
  const { data, error } = await admin
    .from("banners")
    .select("id, title, subtitle, image_url, cta_text, cta_url, sort_order")
    .eq("active", true)
    .order("sort_order");
  if (error) return sendDbError(req, res, error);
  const rows = (data ?? []).map((b) => ({
    ...b,
    // TR-2 AC-2.4: the admin route checks image_url on save; a row written around the API is checked again here.
    image_url: isSafeBannerUrl(b.image_url) ? b.image_url : null,
    cta_url: formatStorefrontCtaUrl(b.cta_url),
  }));
  res.set("Cache-Control", "public, max-age=60, stale-while-revalidate=300");
  res.vary("Origin");
  res.vary("X-Store-Id");
  return res.json(rows);
});

export default router;
