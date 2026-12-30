import { Router } from "express";
import { storeDb, type DbHandle } from "../lib/store-db";
import { searchProducts } from "../lib/rpc";
import { matchesAllWords, searchWords } from "../lib/search-fold";
import { MAX_FUZZY_QUERY_LENGTH, rankFuzzyCategories, rankFuzzyProducts } from "../lib/search-fuzzy";
import { platformStatus } from "../middlewares/platformStatus";

const router = Router();

type FoundRow = { id: string; slug: string; title: string; price: number | string };
type TranslationRow = { lang_code: string; title: string | null; description: string | null };
type FallbackProductRow = {
  id: string;
  slug: string;
  price: number | string;
  brand: string | null;
  product_translations: TranslationRow[] | null;
};

const DEFAULT_LIMIT = 6;
const MAX_LIMIT = 50;
const FUZZY_SCAN_LIMIT = 1000;

function parseProductLimit(raw: unknown): number {
  const value = Array.isArray(raw) ? raw[0] : raw;
  const parsed = typeof value === "string" ? Number.parseInt(value, 10) : NaN;
  if (!Number.isFinite(parsed) || parsed < 1) return DEFAULT_LIMIT;
  return Math.min(parsed, MAX_LIMIT);
}

async function attachFirstImages(admin: DbHandle, rows: FoundRow[]) {
  if (!rows.length) return [];
  const { data: images } = await admin
    .from("product_images")
    .select("product_id, url, sort_order")
    .in("product_id", rows.map((r) => r.id));
  const firstImage = new Map<string, { url: string; sort: number }>();
  for (const img of images ?? []) {
    const sort = img.sort_order ?? 0;
    const seen = firstImage.get(img.product_id);
    if (!seen || sort < seen.sort) firstImage.set(img.product_id, { url: img.url, sort });
  }
  return rows.map((r) => ({
    id: r.id,
    slug: r.slug,
    title: r.title,
    price: r.price,
    image: firstImage.get(r.id)?.url ?? null,
  }));
}

// #707: fallback fuzzy scan on the store's active products when exact search_products returns 0 rows.
async function fuzzyProductFallback(
  admin: DbHandle,
  query: string,
  lang: string,
  limit: number,
  onError: (err: unknown) => void,
): Promise<FoundRow[]> {
  const { data, error } = await admin
    .from("products")
    .select("id, slug, price, brand, product_translations(lang_code, title, description)")
    .eq("status", "active")
    .gt("price", 0)
    .order("id")
    .limit(FUZZY_SCAN_LIMIT);
  if (error) {
    onError(error);
    return [];
  }

  const candidates: Array<FoundRow & { haystack: string }> = [];
  for (const row of (data ?? []) as FallbackProductRow[]) {
    if (!Number.isFinite(Number(row.price)) || Number(row.price) <= 0) continue;
    const translations = row.product_translations ?? [];
    const own = translations.find((t) => t.lang_code === lang && t.title);
    if (!own?.title) continue;
    const haystack = [row.brand, ...translations.flatMap((t) => [t.title, t.description])]
      .filter((part): part is string => Boolean(part))
      .join(" ");
    candidates.push({ id: row.id, slug: row.slug, title: own.title, price: row.price, haystack });
  }

  return rankFuzzyProducts(
    candidates,
    query,
    (c) => ({ id: c.id, title: c.title, haystack: c.haystack }),
    limit,
  ).map(({ id, slug, title, price }) => ({ id, slug, title, price }));
}

// GET /api/search/suggest?q=...&locale=az&limit=6
// #673: products come from search_products and categories are compared with folded letters, so "hediyye" finds
// "Hədiyyə" here as on the search page.
// #707: when exact search returns 0 results, fall back to typo-tolerant matching on the store's active catalog.
router.get("/search/suggest", platformStatus("storefront_read"), async (req, res): Promise<void> => {
  const q = Array.isArray(req.query.q) ? req.query.q[0] : req.query.q;
  const locale = Array.isArray(req.query.locale) ? req.query.locale[0] : req.query.locale;

  const query = (typeof q === "string" ? q : "").trim().slice(0, MAX_FUZZY_QUERY_LENGTH);
  const lang = typeof locale === "string" ? locale : "az";
  const productLimit = parseProductLimit(req.query.limit);

  if (query.length < 2) {
    res.json({ products: [], categories: [] });
    return;
  }

  const admin = storeDb(req);
  const words = searchWords(query);

  // Top N product suggestions (ignore price <= 0), in search_products' order; fuzzy fallback on 0 hits.
  const productsPromise = searchProducts(admin, query, lang).then(async ({ data, error }) => {
    if (error) {
      req.log.warn({ err: error }, "search_products RPC failed");
      return [];
    }
    const exactRows = ((data ?? []) as FoundRow[])
      .filter((r) => Number.isFinite(Number(r.price)) && Number(r.price) > 0)
      .slice(0, productLimit);
    const rows = exactRows.length > 0
      ? exactRows
      : await fuzzyProductFallback(admin, query, lang, productLimit, (err) => {
          req.log.warn({ err }, "search suggest fuzzy product fallback failed");
        });
    return attachFirstImages(admin, rows);
  });

  // Top 3 category suggestions. A shop has tens of categories, so they are compared here.
  const categoriesPromise = admin
    .from("category_translations")
    .select("category_id, title, categories(id, slug)")
    .eq("lang_code", lang)
    .then(({ data }) => {
      const all = data ?? [];
      const exact = all.filter((ct) => matchesAllWords(ct.title ?? "", words)).slice(0, 3);
      const picked = exact.length > 0
        ? exact
        : rankFuzzyCategories(all, query, (ct) => ct.title ?? "", 3);
      return picked.map((ct) => ({
        id: ct.categories?.id ?? ct.category_id,
        slug: ct.categories?.slug,
        title: ct.title,
      }));
    });

  const [products, categories] = await Promise.all([productsPromise, categoriesPromise]);

  res.json({ products, categories });
});

export default router;
