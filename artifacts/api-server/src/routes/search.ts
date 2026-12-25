import { Router } from "express";
import { storeDb } from "../lib/store-db";
import { searchProducts } from "../lib/rpc";
import { matchesAllWords, searchWords } from "../lib/search-fold";
import { platformStatus } from "../middlewares/platformStatus";

const router = Router();

type FoundRow = { id: string; slug: string; title: string; price: number | string };

// GET /api/search/suggest?q=...&locale=az
// #673: products come from search_products and categories are compared with folded letters, so "hediyye" finds
// "Hədiyyə" here as on the search page.
router.get("/search/suggest", platformStatus("storefront_read"), async (req, res): Promise<void> => {
  const q = Array.isArray(req.query.q) ? req.query.q[0] : req.query.q;
  const locale = Array.isArray(req.query.locale) ? req.query.locale[0] : req.query.locale;

  const query = (typeof q === "string" ? q : "").trim();
  const lang = typeof locale === "string" ? locale : "az";

  if (query.length < 2) {
    res.json({ products: [], categories: [] });
    return;
  }

  const admin = storeDb(req);
  const words = searchWords(query);

  // Top 6 product suggestions (ignore price <= 0), in search_products' order.
  const productsPromise = searchProducts(admin, query, lang).then(async ({ data }) => {
    const rows = ((data ?? []) as FoundRow[])
      .filter((r) => Number.isFinite(Number(r.price)) && Number(r.price) > 0)
      .slice(0, 6);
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
  });

  // Top 3 category suggestions. A shop has tens of categories, so they are compared here.
  const categoriesPromise = admin
    .from("category_translations")
    .select("category_id, title, categories(id, slug)")
    .eq("lang_code", lang)
    .then(({ data }) =>
      (data ?? [])
        .filter((ct) => matchesAllWords(ct.title ?? "", words))
        .slice(0, 3)
        .map((ct) => ({
          id: ct.categories?.id ?? ct.category_id,
          slug: ct.categories?.slug,
          title: ct.title,
        }))
    );

  const [products, categories] = await Promise.all([productsPromise, categoriesPromise]);

  res.json({ products, categories });
});

export default router;
