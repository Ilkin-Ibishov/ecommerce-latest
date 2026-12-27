import { Router } from "express";
import type { z } from "zod";
import { GetProductPricesBody } from "@workspace/api-zod";
import { validate } from "../middlewares/validate";
import { storeDb } from "../lib/store-db";
import { sendDbError } from "../lib/db-error";
import { platformStatus } from "../middlewares/platformStatus";
import { param } from "../lib/param";

const router = Router();
const BRAND_SCAN_LIMIT = 1000;
const BRAND_DEFAULT_LIMIT = 200;
const BRAND_MAX_LIMIT = 200;

// GET /api/products/brands — bounded distinct brand list for storefront filter
router.get("/products/brands", platformStatus("storefront_read"), async (req, res): Promise<void> => {
  const rawLimit = typeof req.query.limit === "string" ? parseInt(req.query.limit, 10) : BRAND_DEFAULT_LIMIT;
  const limit = Number.isFinite(rawLimit) && rawLimit >= 1
    ? Math.min(BRAND_MAX_LIMIT, rawLimit)
    : BRAND_DEFAULT_LIMIT;

  const admin = storeDb(req);
  const { data, error } = await admin
    .from("products")
    .select("brand")
    .not("brand", "is", null)
    .neq("brand", "")
    .eq("status", "active")
    .gt("price", 0)
    .order("brand", { ascending: true })
    .limit(BRAND_SCAN_LIMIT);

  if (error) {
    sendDbError(req, res, error, { logMessage: "Failed to fetch product brands" });
    return;
  }

  const seen = new Set<string>();
  for (const row of data ?? []) {
    const trimmed = typeof row.brand === "string" ? row.brand.trim() : "";
    if (trimmed) {
      seen.add(trimmed);
      if (seen.size >= limit) break;
    }
  }

  res.json({ brands: [...seen].sort((a, b) => a.localeCompare(b)) });
});

// POST /api/products/prices — bulk price check for cart items (storefront_read gated)
router.post("/products/prices", platformStatus("storefront_read"), validate(GetProductPricesBody), async (req, res) => {
  const { product_ids } = req.validatedBody as z.infer<typeof GetProductPricesBody>;

  const admin = storeDb(req);
  const { data } = await admin
    .from("products")
    .select("id, price, stock, slug, product_variants(id, price, is_default)")
    .in("id", product_ids)
    // #658: a hidden or archived product gets no price, so the cart treats it as no longer sold.
    .eq("status", "active");

  const { data: availRows } = await (admin as any)
    .from("product_variant_public_availability")
    .select("variant_id, product_id, available_quantity")
    .in("product_id", product_ids);

  const availMap = new Map<string, number | null>();
  const variantAvailMap = new Map<string, number | null>();
  for (const row of availRows ?? []) {
    const val = row.available_quantity === null ? null : Number(row.available_quantity);
    if (row.variant_id) variantAvailMap.set(row.variant_id, val);
    const cur = availMap.get(row.product_id);
    if (val === null || cur === null) {
      availMap.set(row.product_id, null);
    } else {
      availMap.set(row.product_id, (cur ?? 0) + val);
    }
  }

  const priceMap: Record<string, {
    price: number;
    stock: number;
    available: number | null;
    slug: string;
    variants: Record<string, { price: number; available: number | null }>;
  }> = {};
  for (const p of data ?? []) {
    const available = availMap.has(p.id) ? availMap.get(p.id)! : Number(p.stock);
    const variants = ((p as any).product_variants ?? []) as Array<{ id: string; price: number | string; is_default?: boolean }>;
    const defaultVariant = variants.find((v) => v.is_default) ?? variants[0];
    const chargedPrice = defaultVariant ? Number(defaultVariant.price) : Number(p.price);
    if (!Number.isFinite(chargedPrice) || chargedPrice <= 0) continue;
    const perVariant: Record<string, { price: number; available: number | null }> = {};
    for (const v of variants) {
      const vp = Number(v.price);
      if (!Number.isFinite(vp) || vp <= 0) continue;
      perVariant[v.id] = {
        price: vp,
        available: variantAvailMap.has(v.id) ? variantAvailMap.get(v.id)! : null,
      };
    }
    priceMap[p.id] = {
      price: chargedPrice,
      stock: available === null ? (Number(p.stock) || 0) : available,
      available,
      slug: p.slug,
      variants: perVariant,
    };
  }

  res.json(priceMap);
});

// GET /api/products/:id/related — uses product_categories
router.get("/products/:id/related", platformStatus("storefront_read"), async (req, res) => {
  const admin = storeDb(req);
  const id = param(req, "id");

  // Find categories for this product via product_categories
  const { data: catLinks } = await admin
    .from("product_categories")
    .select("category_id")
    .eq("product_id", id);

  if (!catLinks || catLinks.length === 0) return res.json([]);

  const categoryIds = catLinks.map((s) => s.category_id);

  // Find sibling products in same categories
  const { data: siblingLinks } = await admin
    .from("product_categories")
    .select("product_id")
    .in("category_id", categoryIds)
    .neq("product_id", id)
    .limit(20);

  if (!siblingLinks || siblingLinks.length === 0) return res.json([]);

  const productIds = [...new Set(siblingLinks.map((p) => p.product_id))].slice(0, 8);

  const { data: products } = await admin
    .from("products")
    .select("id, slug, price, original_price, stock, is_on_sale, is_deal_of_day, brand, product_images(*), product_translations(*)")
    .in("id", productIds)
    .eq("status", "active")
    .gt("price", 0)
    .order("sort_order")
    .limit(8);

  if (products && products.length > 0) {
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

  return res.json(products ?? []);
});

// GET /api/products/:id/specs
router.get("/products/:id/specs", platformStatus("storefront_read"), async (req, res): Promise<void> => {
  const admin = storeDb(req);
  const id = param(req, "id");
  const { data, error } = await admin
    .from("product_specs")
    .select("id, spec_key, spec_value, sort_order")
    .eq("product_id", id)
    .order("sort_order");
  if (error) {
    sendDbError(req, res, error);
    return;
  }
  res.json(data ?? []);
});

export default router;
