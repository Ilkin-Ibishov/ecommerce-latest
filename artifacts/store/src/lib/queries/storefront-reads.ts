import type { createClient } from "@/lib/supabase/client";
import { summarizeAvailability } from "@/lib/storefront/option-choice";

/**
 * Storefront Supabase reads (audit D6, issue #153): the table, select string and filters used by the
 * storefront pages live here instead of inside the pages. Each function returns the query builder
 * unchanged, so callers keep their own awaiting, cancellation and error handling.
 * #658: the shop window shows only active products. RLS already hides the rest from visitors and customers; the
 * explicit filter keeps a signed-in team member's view of the shop window the same.
 */
type Client = ReturnType<typeof createClient>;

export function selectProductBySlug(supabase: Client, slug: string) {
  return supabase
    .from("products")
    .select(
      "*, product_images(id, url, alt_text, sort_order, variant_id), product_translations(id, lang_code, title, description), product_categories(category_id), product_option_types(id, name, sort_order, product_option_values(id, value, sort_order)), product_variants(id, sku, price, is_default, sort_order, track_stock, archived_at, variant_option_values(option_value_id))",
    )
    .eq("slug", slug)
    .eq("status", "active")
    .maybeSingle();
}

export function selectApprovedComments(supabase: Client, productId: string) {
  return supabase
    .from("comments")
    .select("id, content, rating, created_at, users(full_name)")
    .eq("product_id", productId)
    .eq("approved", true)
    .order("created_at", { ascending: false })
    .limit(10);
}

export function selectProductAvailability(supabase: Client, productId: string) {
  return selectAvailabilityForProducts(supabase, [productId]);
}

/** Through the function, not the view: the view computes every variant of the store before it can be filtered. */
export async function selectAvailabilityForProducts(supabase: Client, productIds: string[]) {
  const res = await supabase.rpc("product_variant_availability_for", { p_product_ids: productIds });
  // The web build can arrive before the migration (the function is unknown): read the old view until then.
  if (res.error && (res.error.code === "PGRST202" || res.status === 404)) {
    const old = await supabase
      .from("product_variant_public_availability")
      .select("product_id, variant_id, available_quantity")
      .in("product_id", productIds);
    // A view's columns are typed as nullable; a row always has its product.
    return { ...old, data: (old.data ?? []).flatMap((r) => (r.product_id ? [{ ...r, product_id: r.product_id }] : [])) };
  }
  return res;
}

/** Prices of the active (not archived) variants of the listed products. */
export function selectActivePricesForProducts(supabase: Client, productIds: string[]) {
  return supabase.from("product_variants").select("product_id, price").in("product_id", productIds).is("archived_at", null);
}

/** What a product card needs beyond the product row: stock, variant count and the "from" price. Throws on a failed read. */
export async function fetchListingSummary(supabase: Client, productIds: string[]) {
  if (productIds.length === 0) return summarizeAvailability([]);
  const [availability, prices] = await Promise.all([
    selectAvailabilityForProducts(supabase, productIds),
    selectActivePricesForProducts(supabase, productIds),
  ]);
  // Thrown, so a failed read is not cached as "no stock data".
  const error = availability.error ?? prices.error;
  if (error) throw error;
  return summarizeAvailability(availability.data ?? [], prices.data ?? []);
}

/** Products from an API list with their variant count and "from" price added; on a failed read they come back unchanged. */
export async function withFromPrice<T extends { id: string }>(supabase: Client, products: T[]): Promise<Array<T & { fromPrice?: number; variantCount?: number }>> {
  try {
    const summary = await fetchListingSummary(supabase, products.map((p) => p.id));
    return products.map((p) => ({ ...p, fromPrice: summary.get(p.id)?.fromPrice, variantCount: summary.get(p.id)?.variantCount }));
  } catch {
    return products;
  }
}

export function selectInStockProductIds(supabase: Client) {
  return (supabase as any)
    .from("product_variant_public_availability")
    .select("product_id")
    .or("available_quantity.gt.0,available_quantity.is.null");
}

/** Only what the home cards and the popular list on the search page render. */
const CARD_SELECT =
  "id, slug, price, original_price, stock, is_on_sale, is_deal_of_day, brand, product_images(url, sort_order), product_translations(lang_code, title)";

/** Active, priced products with the flag, each with its first image only. */
function selectCards(supabase: Client, flag: "is_featured" | "is_on_sale" | "is_deal_of_day") {
  return supabase
    .from("products")
    .select(CARD_SELECT)
    .eq(flag, true)
    .eq("status", "active")
    .gt("price", 0)
    .order("sort_order")
    .order("sort_order", { referencedTable: "product_images" })
    .limit(1, { referencedTable: "product_images" });
}

/** Home page product shelves. The deal of the day is a single row (maybeSingle), the others are lists of 8. */
export function selectHomeShelf(supabase: Client, flag: "is_featured" | "is_on_sale") {
  return selectCards(supabase, flag).limit(8);
}

export function selectDealOfTheDay(supabase: Client) {
  return selectCards(supabase, "is_deal_of_day").limit(1).maybeSingle();
}

export interface ProductsPageFilters {
  offset: number;
  pageSize: number;
  sale: boolean;
  deal: boolean;
  brand: string;
  /** null = no stock filter; an empty list matches nothing */
  inStockIds: string[] | null;
  priceMin: string;
  priceMax: string;
  sort: string;
}

/** The listing query of the products page (filters and sort as the page's URL params describe them). */
export function buildProductsPageQuery(supabase: Client, f: ProductsPageFilters) {
  let query = (supabase as any)
    .from("products")
    .select("id, slug, price, original_price, stock, is_on_sale, is_deal_of_day, brand, product_images(*), product_translations(*)", { count: "exact" })
    .eq("status", "active")
    .gt("price", 0)
    .range(f.offset, f.offset + f.pageSize - 1);

  if (f.sale) query = query.eq("is_on_sale", true);
  if (f.deal) query = query.eq("is_deal_of_day", true);
  if (f.brand) query = query.eq("brand", f.brand);
  if (f.inStockIds) {
    query = f.inStockIds.length > 0
      ? query.in("id", f.inStockIds)
      : query.eq("id", "00000000-0000-0000-0000-000000000000");
  }
  if (f.priceMin) query = query.gte("price", parseFloat(f.priceMin));
  if (f.priceMax) query = query.lte("price", parseFloat(f.priceMax));

  if (f.sort === "price_asc") query = query.order("price", { ascending: true }).order("id", { ascending: true });
  else if (f.sort === "price_desc") query = query.order("price", { ascending: false }).order("id", { ascending: false });
  else if (f.sort === "newest") query = query.order("created_at", { ascending: false }).order("id", { ascending: false });
  else query = query.order("sort_order").order("id");
  return query;
}

/** Search fallback when the full-text RPC fails: a title ilike in the current language. */
export function selectTitleSearchFallback(supabase: Client, locale: string, q: string) {
  return (supabase as any)
    .from("product_translations")
    .select("product_id, title, description, products(id, slug, status, price, original_price, is_on_sale, is_deal_of_day, stock, brand, product_images(url, sort_order))")
    .eq("lang_code", locale)
    .ilike("title", `%${q}%`)
    .limit(50);
}

/** Fetches product card fields and images for search RPC results by slug. */
export function selectProductImagesBySlugs(supabase: Client, slugs: string[]) {
  return (supabase as any)
    .from("products")
    .select("id, slug, original_price, is_on_sale, is_deal_of_day, stock, brand, product_images(url, sort_order)")
    .in("slug", slugs)
    .eq("status", "active");
}

/** Fetches sale price and stock metadata for wishlist products by ID. */
export function selectProductsMetaByIds(supabase: Client, productIds: string[]) {
  return (supabase as any)
    .from("products")
    .select("id, original_price, is_on_sale, stock")
    .in("id", productIds);
}
