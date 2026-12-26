import { storeDb } from "../lib/store-db";
import { platformStatus } from "../middlewares/platformStatus";
import { router, SUPPORTED_LOCALES, type Locale } from "./pages-shared";
import { param } from "../lib/param";
import { sendInternalError } from "../lib/db-error";

/**
 * GET /api/pages
 * Public endpoint — returns published pages with nav flags, ordered by sort_order ascending.
 * Accepts optional ?locale=xx query param to return titles in the requested locale.
 */
router.get("/pages", platformStatus("storefront_read"), async (req, res): Promise<void> => {
  const supabase = storeDb(req);
  const locale = (req.query.locale as string) ?? "az";
  const resolvedLocale: Locale = SUPPORTED_LOCALES.includes(locale as Locale)
    ? (locale as Locale)
    : "az";

  const { data: pages, error } = await supabase
    .from("pages")
    .select("id, slug, show_in_header, show_in_footer, sort_order, page_translations(locale, title)")
    .eq("published", true)
    .order("sort_order", { ascending: true });

  if (error) {
    sendInternalError(req, res, { error }, "Failed to fetch pages");
    return;
  }

  const result = (pages ?? []).map((page) => {
    const translations: Array<{ locale: string; title: string }> = page.page_translations ?? [];

    // Resolve title: requested locale → az fallback → first available → empty
    const localeTranslation = translations.find((t) => t.locale === resolvedLocale);
    const azFallback = translations.find((t) => t.locale === "az");
    const title = localeTranslation?.title ?? azFallback?.title ?? translations[0]?.title ?? "";

    return {
      id: page.id,
      slug: page.slug,
      title,
      show_in_header: page.show_in_header,
      show_in_footer: page.show_in_footer,
      sort_order: page.sort_order,
    };
  });

  res.set("Cache-Control", "public, max-age=60, stale-while-revalidate=300");
  res.vary("Origin");
  res.vary("X-Store-Id");
  res.json(result);
});

/**
 * GET /api/pages/:slug
 * Public endpoint — returns page + translation for the requested locale.
 * Accepts ?locale=xx query param. Falls back: requested locale → az → 404.
 * Only returns published pages.
 */
router.get("/pages/:slug", platformStatus("storefront_read"), async (req, res): Promise<void> => {
  const supabase = storeDb(req);
  const raw = param(req, "slug");
  const slug = raw;
  const locale = (req.query.locale as string) ?? "az";
  const resolvedLocale: Locale = SUPPORTED_LOCALES.includes(locale as Locale)
    ? (locale as Locale)
    : "az";

  // Fetch page by slug — must be published
  const { data: page, error } = await supabase
    .from("pages")
    .select("id, slug, is_system, published, show_in_header, show_in_footer, sort_order, created_at, updated_at, page_translations(id, locale, title, content, meta_title, meta_description)")
    .eq("slug", slug)
    .eq("published", true)
    .single();

  if (error || !page) {
    res.status(404).json({ error: "Page not found" });
    return;
  }

  const translations: Array<{
    id: string;
    locale: string;
    title: string;
    content: string;
    meta_title: string | null;
    meta_description: string | null;
  }> = page.page_translations ?? [];

  // Locale fallback: requested locale → az → not found
  let translation = translations.find((t) => t.locale === resolvedLocale);
  if (!translation) {
    translation = translations.find((t) => t.locale === "az");
  }

  if (!translation) {
    res.status(404).json({ error: "Translation not available" });
    return;
  }

  // Return page metadata + resolved translation
  res.set("Cache-Control", "public, max-age=60, stale-while-revalidate=300");
  res.vary("Origin");
  res.vary("X-Store-Id");
  res.json({
    id: page.id,
    slug: page.slug,
    is_system: page.is_system,
    published: page.published,
    show_in_header: page.show_in_header,
    show_in_footer: page.show_in_footer,
    sort_order: page.sort_order,
    created_at: page.created_at,
    updated_at: page.updated_at,
    translation: {
      id: translation.id,
      locale: translation.locale,
      title: translation.title,
      content: translation.content,
      meta_title: translation.meta_title,
      meta_description: translation.meta_description,
    },
    available_locales: translations.map((t) => t.locale),
  });
});
