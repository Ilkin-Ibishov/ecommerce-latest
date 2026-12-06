import { Router } from "express";
import { getAdminSupabase } from "../lib/supabase";
import { platformStatus } from "../middlewares/platformStatus";

const router = Router();

// GET /api/categories/:slug/products
// Returns products for a category using product_categories
router.get("/categories/:slug/products", platformStatus("storefront_read"), async (req, res) => {
  const admin = getAdminSupabase();
  const slug = Array.isArray(req.params.slug) ? req.params.slug[0] : req.params.slug;
  const page = Math.max(1, parseInt((req.query.page as string) ?? "1", 10));
  const pageSize = Math.min(100, parseInt((req.query.limit as string) ?? "24", 10));
  const sort = (req.query.sort as string) ?? "sort_order";

  // 1. Get category id from slug
  const { data: cat } = await admin
    .from("categories")
    .select("id, slug, icon_url, category_translations(*)")
    .eq("slug", slug)
    .single();

  if (!cat) return res.status(404).json({ error: "Category not found" });

  // 2. Get all product ids linked to this category
  const { data: links } = await admin
    .from("product_categories")
    .select("product_id")
    .eq("category_id", cat.id);

  const allIds: string[] = (links ?? []).map((s) => s.product_id);

  if (allIds.length === 0) {
    return res.json({ category: cat, products: [], total: 0, page, pageSize });
  }

  // 3. Fetch products with sorting
  let query = admin
    .from("products")
    .select("id, slug, price, original_price, stock, is_on_sale, is_deal_of_day, brand, sort_order, created_at, product_images(*), product_translations(*)", { count: "exact" })
    .in("id", allIds)
    .gt("price", 0);

  if (sort === "price_asc") query = query.order("price", { ascending: true });
  else if (sort === "price_desc") query = query.order("price", { ascending: false });
  else if (sort === "newest") query = query.order("created_at", { ascending: false });
  else query = query.order("sort_order", { ascending: true });

  const offset = (page - 1) * pageSize;
  query = query.range(offset, offset + pageSize - 1);

  const { data: products, count } = await query;
  const total = count ?? (products ?? []).length;

  if (products && products.length > 0) {
    const productIds = products.map((p) => p.id);
    const { data: availRows } = await (admin as any)
      .from("product_variant_public_availability")
      .select("product_id, available_quantity")
      .in("product_id", productIds);

    const availMap = new Map<string, number | null>();
    for (const row of availRows ?? []) {
      const cur = availMap.get(row.product_id);
      if (row.available_quantity === null || cur === null) {
        availMap.set(row.product_id, null);
      } else {
        availMap.set(row.product_id, (cur ?? 0) + Number(row.available_quantity));
      }
    }

    for (const p of products) {
      if (availMap.has(p.id)) {
        const val = availMap.get(p.id)!;
        if (val !== null) {
          p.stock = val;
        }
        (p as { available_quantity?: number | null }).available_quantity = val;
      }
    }
  }

  return res.json({ category: cat, products: products ?? [], total, page, pageSize });
});

// GET /api/categories — list all categories with translations
router.get("/categories", platformStatus("storefront_read"), async (req, res) => {
  const admin = getAdminSupabase();
  const { data } = await admin
    .from("categories")
    .select("id, slug, icon_url, parent_id, category_translations(*)")
    .order("slug");
  return res.json(data ?? []);
});

export default router;
