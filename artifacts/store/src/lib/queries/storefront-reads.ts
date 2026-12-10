import type { createClient } from "@/lib/supabase/client";

/**
 * Storefront Supabase reads (audit D6, issue #153): the table, select string and filters used by the
 * storefront pages live here instead of inside the pages. Each function returns the query builder
 * unchanged, so callers keep their own awaiting, cancellation and error handling.
 */
type Client = ReturnType<typeof createClient>;

/** Every category, children included; the page groups them under their parent. */
export function selectAllCategoriesWithTitles(supabase: Client) {
  return supabase.from("categories").select("*, category_translations(*)").order("id");
}

export function selectRootCategories(supabase: Client, limit?: number) {
  const q = supabase.from("categories").select("*, category_translations(*)").is("parent_id", null);
  return limit ? q.limit(limit) : q;
}

export function selectRootCategoryTitles(supabase: Client) {
  return supabase.from("categories").select("id, slug, category_translations(*)").is("parent_id", null);
}

export function selectProductBySlug(supabase: Client, slug: string) {
  return supabase
    .from("products")
    .select("*, product_images(id, url, alt_text, sort_order), product_translations(id, lang_code, title, description), product_categories(category_id)")
    .eq("slug", slug)
    .single();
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
  return (supabase as any).from("product_variant_public_availability").select("available_quantity").eq("product_id", productId);
}

export function selectAvailabilityForProducts(supabase: Client, productIds: string[]) {
  return (supabase as any)
    .from("product_variant_public_availability")
    .select("product_id, available_quantity")
    .in("product_id", productIds);
}

export function selectInStockProductIds(supabase: Client) {
  return (supabase as any)
    .from("product_variant_public_availability")
    .select("product_id")
    .or("available_quantity.gt.0,available_quantity.is.null");
}

/** Home page product shelves. The deal of the day is a single row (maybeSingle), the others are lists of 8. */
export function selectHomeShelf(supabase: Client, flag: "is_featured" | "is_on_sale") {
  return supabase.from("products").select("*, product_images(*), product_translations(*)").eq(flag, true).gt("price", 0).order("sort_order").limit(8);
}

export function selectDealOfTheDay(supabase: Client) {
  return supabase.from("products").select("*, product_images(*), product_translations(*)").eq("is_deal_of_day", true).gt("price", 0).order("sort_order").limit(1).maybeSingle();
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

  if (f.sort === "price_asc") query = query.order("price", { ascending: true });
  else if (f.sort === "price_desc") query = query.order("price", { ascending: false });
  else if (f.sort === "newest") query = query.order("created_at", { ascending: false });
  else query = query.order("sort_order").order("id");
  return query;
}

/** Search fallback when the full-text RPC fails: a title ilike in the current language. */
export function selectTitleSearchFallback(supabase: Client, locale: string, q: string) {
  return (supabase as any)
    .from("product_translations")
    .select("product_id, title, description, products(id, slug, price, product_images(*))")
    .eq("lang_code", locale)
    .ilike("title", `%${q}%`)
    .limit(50);
}

export function selectProductImagesBySlugs(supabase: Client, slugs: string[]) {
  return (supabase as any)
    .from("products")
    .select("id, slug, product_images(url, sort_order)")
    .in("slug", slugs);
}
