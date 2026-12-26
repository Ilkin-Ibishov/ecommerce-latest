import { Router } from "express";
import { storeDb } from "../lib/store-db";
import { platformStatus } from "../middlewares/platformStatus";
import { param } from "../lib/param";
import { visibleProductCounts, loadCategories, publicCategory } from "../lib/category-reads";

const router = Router();

const PRODUCT_SELECT =
  "id, slug, price, original_price, stock, is_on_sale, is_deal_of_day, brand, sort_order, created_at, product_images(*), product_translations(*), product_categories!inner(category_id)";

// GET /api/categories/:slug/products (S12, design note categories-and-delivery-methods.md §2 rules 4-7).
// A main category lists its own and its visible subcategories' products; `sub` narrows to one subcategory.
// A hidden category is a 404; an old link answers 301 to the category's live link.
router.get("/categories/:slug/products", platformStatus("storefront_read"), async (req, res) => {
  const admin = storeDb(req);
  const slug = param(req, "slug");
  const page = Math.max(1, parseInt((req.query.page as string) ?? "1", 10) || 1);
  const pageSize = Math.min(100, Math.max(1, parseInt((req.query.limit as string) ?? "24", 10) || 24));
  const sort = (req.query.sort as string) ?? "sort_order";
  const subSlug = typeof req.query.sub === "string" && req.query.sub !== "" ? req.query.sub : null;

  const { rows, visible } = await loadCategories(admin);
  const cat = rows.find((r) => r.slug === slug);
  if (!cat) {
    const renamed = rows.find((r) => r.previous_slugs.includes(slug) && visible.has(r.id));
    if (renamed) {
      const qs = new URLSearchParams(req.query as Record<string, string>).toString();
      res.set("Location", `/api/categories/${encodeURIComponent(renamed.slug)}/products${qs ? `?${qs}` : ""}`);
      // A browser keeps a 301 forever unless told not to; a slug can be renamed back, and store subdomains share
      // one cache, so the redirect is never stored.
      res.set("Cache-Control", "no-store");
      return res.status(301).json({ redirect_to: renamed.slug });
    }
    return res.status(404).json({ error: "Category not found" });
  }
  if (!visible.has(cat.id)) return res.status(404).json({ error: "Category not found" });

  const subs = rows.filter((r) => r.parent_id === cat.id && visible.has(r.id));
  let categoryIds = [cat.id, ...subs.map((s) => s.id)];
  if (subSlug) {
    const sub = subs.find((s) => s.slug === subSlug);
    if (!sub) return res.status(404).json({ error: "Subcategory not found" });
    categoryIds = [sub.id];
  }

  const counts = await visibleProductCounts(admin);
  const subcategories = subs.map((s) => ({ ...publicCategory(s), product_count: counts.get(s.id) ?? 0 }));

  let query = admin
    .from("products")
    .select(PRODUCT_SELECT, { count: "exact" })
    .in("product_categories.category_id", categoryIds)
    .eq("status", "active")
    .gt("price", 0);
  if (sort === "price_asc") query = query.order("price", { ascending: true });
  else if (sort === "price_desc") query = query.order("price", { ascending: false });
  else if (sort === "newest") query = query.order("created_at", { ascending: false });
  else query = query.order("sort_order", { ascending: true });

  const offset = (page - 1) * pageSize;
  const { data, count, error } = await query.range(offset, offset + pageSize - 1);
  if (error) throw error;
  const products = (data ?? []).map(({ product_categories: _links, ...p }) => p) as Array<Record<string, unknown> & { id: string; stock: number | null }>;
  const total = count ?? products.length;

  if (products.length > 0) {
    const { data: availRows } = await (admin as any)
      .from("product_variant_public_availability")
      .select("product_id, available_quantity")
      .in("product_id", products.map((p) => p.id));
    const availMap = new Map<string, number | null>();
    for (const row of availRows ?? []) {
      const cur = availMap.get(row.product_id);
      if (row.available_quantity === null || cur === null) availMap.set(row.product_id, null);
      else availMap.set(row.product_id, (cur ?? 0) + Number(row.available_quantity));
    }
    for (const p of products) {
      if (!availMap.has(p.id)) continue;
      const val = availMap.get(p.id)!;
      if (val !== null) p.stock = val;
      p.available_quantity = val;
    }
  }

  // product_count: the whole category (own and visible subcategories), so the "Hamısı" chip keeps it when `sub` narrows.
  res.set("Cache-Control", "public, max-age=60, stale-while-revalidate=300");
  res.vary("Origin");
  res.vary("X-Store-Id");
  return res.json({ category: { ...publicCategory(cat), product_count: counts.get(cat.id) ?? 0 }, subcategories, products, total, page, pageSize });
});

// GET /api/categories: the visible categories in menu order, each with its visible product count (a main
// category's count includes its subcategories', each product once). The storefront menu leaves out a category
// whose count is 0 (rule 5, a screen job: docs/audits/s12-open-items.md item 4); the API lists it with 0.
router.get("/categories", platformStatus("storefront_read"), async (req, res) => {
  const admin = storeDb(req);
  const [{ rows, visible }, counts] = await Promise.all([loadCategories(admin), visibleProductCounts(admin)]);
  res.set("Cache-Control", "public, max-age=60, stale-while-revalidate=300");
  res.vary("Origin");
  res.vary("X-Store-Id");
  return res.json(
    rows.filter((r) => visible.has(r.id)).map((r) => ({ ...publicCategory(r), product_count: counts.get(r.id) ?? 0 })),
  );
});

export default router;
