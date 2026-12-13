/**
 * Database side of the product import (#257). Everything goes through the request's store-scoped
 * handle, the existing admin_save_product / admin_save_category RPCs and the stock_movements ledger.
 */
import { callAdminRpc } from "../lib/db-error";
import { correctCostIfChanged, IMPORT_COST_NOTE } from "../lib/inventory/variant-cost";
import {
  categoryKey, pickSlug, slugify,
  type ExistingProduct, type ExistingVariant, type ImportRow, type Lang,
} from "./product-import";

type Admin = NonNullable<Express.Request["admin"]>;

interface VariantRow {
  id: string; sku: string | null; price: number | string; on_hand: number | string | null; track_stock: boolean; is_default: boolean;
  products: {
    id: string; slug: string; price: number; original_price: number | null; brand: string | null;
    is_featured: boolean; is_on_sale: boolean; is_deal_of_day: boolean; sort_order: number;
    product_translations: Array<{ lang_code: Lang; title: string; description: string | null }>;
    product_categories: Array<{ category_id: string }>;
    product_images: Array<{ url: string; sort_order: number }>;
  } | null;
}

export interface Lookup {
  bySku: Map<string, ExistingProduct>;
  /** SKUs that belong to a non-default variant (not importable as a simple product). */
  variantOnlySkus: Set<string>;
  variantsBySku: Map<string, ExistingVariant>;
  categories: Map<string, string>; // categoryKey(title) -> category id
  categorySlugs: Set<string>;
  productSlugs: Set<string>;
}

const VARIANT_SELECT =
  "id, sku, price, on_hand, track_stock, is_default, products(id, slug, price, original_price, brand, is_featured, is_on_sale, is_deal_of_day, sort_order, product_translations(lang_code, title, description), product_categories(category_id), product_images(url, sort_order))";

export async function loadLookup(admin: Admin, rows: ImportRow[]): Promise<{ lookup?: Lookup; error?: unknown }> {
  const skus = [...new Set(rows.map((r) => r.sku))];
  const bases = [...new Set(rows.map((r) => slugify(r.name ?? r.sku)).filter(Boolean))];
  const slugLike = bases.map((b) => `slug.like.${b}*`).join(",");
  const [variants, cats, slugs] = await Promise.all([
    admin.from("product_variants").select(VARIANT_SELECT).in("sku", skus),
    admin.from("categories").select("id, slug, category_translations(title)"),
    bases.length ? admin.from("products").select("slug").or(slugLike) : Promise.resolve({ data: [], error: null }),
  ]);
  const error = variants.error ?? cats.error ?? slugs.error;
  if (error) return { error };

  const vrows = (variants.data ?? []) as unknown as VariantRow[];
  const costs = vrows.length
    ? await admin.from("variant_costs").select("variant_id, cost_price, cost_is_free").in("variant_id", vrows.map((v) => v.id))
    : { data: [], error: null };
  if (costs.error) return { error: costs.error };
  // #321: a variant has no cost when it has no cost row, or cost 0 without the "pulsuz" tick (made before S3).
  const costRows: Array<{ variant_id: string; cost_price: number; cost_is_free: boolean }> = costs.data ?? [];
  const costById = new Map(costRows
    .filter((c) => Number(c.cost_price) !== 0 || c.cost_is_free === true)
    .map((c) => [c.variant_id, Number(c.cost_price)]));

  const bySku = new Map<string, ExistingProduct>();
  const variantOnlySkus = new Set<string>();
  const variantsBySku = new Map<string, ExistingVariant>();
  const catIdToKeys = new Map<string, string[]>();
  const categories = new Map<string, string>();
  const categorySlugs = new Set<string>();
  for (const c of (cats.data ?? []) as unknown as Array<{ id: string; slug: string; category_translations: Array<{ title: string }> }>) {
    categorySlugs.add(c.slug);
    const keys = c.category_translations.map((t) => categoryKey(t.title));
    catIdToKeys.set(c.id, keys);
    for (const k of keys) categories.set(k, c.id);
  }
  for (const v of vrows) {
    if (!v.sku || !v.products) continue;
    if (!v.is_default) {
      variantOnlySkus.add(v.sku);
      variantsBySku.set(v.sku, { variantId: v.id, productId: v.products.id, price: Number(v.price), onHand: Number(v.on_hand ?? 0), trackStock: v.track_stock, cost: costById.get(v.id) ?? null });
      continue;
    }
    const p = v.products;
    bySku.set(v.sku, {
      productId: p.id, variantId: v.id, slug: p.slug, price: Number(p.price),
      originalPrice: p.original_price === null ? null : Number(p.original_price), brand: p.brand,
      onHand: Number(v.on_hand ?? 0), trackStock: v.track_stock, cost: costById.get(v.id) ?? null,
      isFeatured: p.is_featured, isOnSale: p.is_on_sale, isDealOfDay: p.is_deal_of_day, sortOrder: p.sort_order,
      titles: Object.fromEntries(p.product_translations.map((t) => [t.lang_code, t.title])),
      descriptions: Object.fromEntries(p.product_translations.filter((t) => t.description).map((t) => [t.lang_code, t.description as string])),
      categoryKeys: p.product_categories.flatMap((pc) => catIdToKeys.get(pc.category_id) ?? []),
      imageUrls: [...p.product_images].sort((a, b) => a.sort_order - b.sort_order).map((i) => i.url),
    });
  }
  return {
    lookup: { bySku, variantOnlySkus, variantsBySku, categories, categorySlugs, productSlugs: new Set((slugs.data ?? []).map((s) => s.slug)) },
  };
}

/** Resolve category names to ids, creating the missing ones (never on a dry run). */
export async function resolveCategories(admin: Admin, lookup: Lookup, names: string[]): Promise<{ ids: string[]; error?: unknown }> {
  const ids: string[] = [];
  for (const name of names) {
    const key = categoryKey(name);
    let id = lookup.categories.get(key);
    if (!id) {
      const base = slugify(name) || "category";
      let slug = base;
      for (let n = 2; lookup.categorySlugs.has(slug); n++) slug = `${base}-${n}`;
      const { data, error } = await callAdminRpc(admin, "admin_save_category", {
        p_category_id: null, p_slug: slug, p_icon_url: null, p_parent_id: null,
        p_translations: [{ lang_code: "az", title: name }],
      });
      if (error || typeof data !== "string") return { ids, error: error ?? new Error("category create failed") };
      id = data;
      lookup.categories.set(key, id);
      lookup.categorySlugs.add(slug);
    }
    if (!ids.includes(id)) ids.push(id);
  }
  return { ids };
}

function translations(titles: ImportRow["titles"], descs: ImportRow["descriptions"], current?: ExistingProduct) {
  const out: Array<{ lang_code: Lang; title: string; description: string | null }> = [];
  for (const lang of ["az", "ru", "en"] as const) {
    const title = titles[lang] ?? current?.titles[lang];
    if (!title) continue;
    out.push({ lang_code: lang, title, description: descs[lang] ?? current?.descriptions[lang] ?? null });
  }
  return out;
}

export async function createProduct(admin: Admin, lookup: Lookup, row: ImportRow, categoryIds: string[], actorId: string): Promise<{ id?: string; error?: unknown; code?: string }> {
  const slug = pickSlug(row.name as string, row.sku, lookup.productSlugs);
  if (!slug) return { code: "slug_unavailable" };
  const track = row.trackStock ?? true;
  const { data, error } = await callAdminRpc(admin, "admin_save_product", {
    p_product_id: null, p_actor_id: actorId,
    p_payload: {
      sku: row.sku, slug, price: row.price, track_stock: track,
      ...(row.compareAtPrice ? { original_price: row.compareAtPrice } : {}),
      ...(row.cost !== undefined ? { cost_price: row.cost } : {}),
      ...(row.costIsFree ? { cost_is_free: true } : {}),
      ...(row.brand ? { brand: row.brand } : {}),
      ...(track && row.stock ? { initial_quantity: row.stock } : {}),
      translations: translations(row.titles, row.descriptions),
      ...(row.imageUrls ? { images: row.imageUrls.map((url) => ({ url })) } : {}),
      category_ids: categoryIds,
    },
  });
  if (error || typeof data !== "string") return { error: error ?? new Error("create failed") };
  lookup.productSlugs.add(slug);
  return { id: data };
}

export async function updateProduct(admin: Admin, ex: ExistingProduct, row: ImportRow, categoryIds: string[], actorId: string): Promise<{ error?: unknown }> {
  const price = row.price ?? ex.price;
  const original = row.compareAtPrice ?? ex.originalPrice;
  const { error } = await callAdminRpc(admin, "admin_save_product", {
    p_product_id: ex.productId, p_actor_id: actorId,
    p_payload: {
      sku: row.sku, slug: ex.slug, price, brand: row.brand ?? ex.brand,
      ...(original !== null && original > price ? { original_price: original } : {}),
      is_featured: ex.isFeatured, is_on_sale: ex.isOnSale && original !== null && original > price, is_deal_of_day: ex.isDealOfDay,
      sort_order: ex.sortOrder,
      translations: translations(row.titles, row.descriptions, ex),
      ...(row.imageUrls ? { images: row.imageUrls.map((url) => ({ url })) } : {}),
      ...(categoryIds.length ? { category_ids: categoryIds } : {}),
    },
  });
  if (error) return { error };
  if (row.cost !== undefined) {
    const corrected = await correctCostIfChanged(admin, ex.variantId, row.cost, IMPORT_COST_NOTE, actorId, row.costIsFree === true);
    if (corrected.error) return { error: corrected.error };
  }
  if (row.stock !== undefined && ex.trackStock && row.stock !== ex.onHand) {
    const { error: moveErr } = await admin.from("stock_movements").insert({
      variant_id: ex.variantId, quantity_delta: row.stock - ex.onHand, reason: "manual_adjustment",
      reference_type: "manual", actor_id: actorId, note: "Product import",
    });
    if (moveErr) return { error: moveErr };
  }
  return {};
}
