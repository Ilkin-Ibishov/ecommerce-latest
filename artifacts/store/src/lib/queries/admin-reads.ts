import type { createClient } from "@/lib/supabase/client";
import { escapeIlike } from "./postgrest";

/**
 * Admin-side Supabase reads (audit D6, issue #153). Pages and their hooks call these instead of
 * `supabase.from(...)`, so the table, select string and filters live in one place.
 * Each function returns the awaited query result unchanged, so callers keep their own error handling.
 */
type Client = ReturnType<typeof createClient>;

export function selectAdminBanners(supabase: Client) {
  return (supabase as any).from("banners").select("*").order("sort_order");
}

export async function selectAdminComments(
  supabase: Client,
  opts: { approved: boolean | null; search: string; offset: number; limit: number },
) {
  let query: any = supabase
    .from("comments")
    .select("*, users(full_name, phone), products(slug, product_translations(lang_code, title))", {
      count: "exact",
    });
  if (opts.approved !== null && typeof query.eq === "function") {
    query = query.eq("approved", opts.approved);
  }
  if (opts.search.trim() && typeof query.ilike === "function") {
    query = query.ilike("content", `%${escapeIlike(opts.search.trim())}%`);
  }
  query = query.order("created_at", { ascending: false });
  if (typeof query.order === "function" && typeof query.range === "function") {
    query = query.order("id", { ascending: false }).range(opts.offset, opts.offset + opts.limit - 1);
  }
  return await query;
}

export async function selectAuditLog(
  supabase: Client,
  opts: { action: string; fromIso: string | null; toIso: string | null; offset: number; limit: number },
) {
  let query = supabase.from("audit_log")
    .select("*, users(full_name)", { count: "exact" })
    .order("created_at", { ascending: false });
  if (opts.action) query = query.eq("action", opts.action);
  if (opts.fromIso) query = query.gte("created_at", opts.fromIso);
  if (opts.toIso) query = query.lte("created_at", opts.toIso);
  return await query.range(opts.offset, opts.offset + opts.limit - 1);
}

export function selectCategoriesWithCounts(supabase: Client) {
  return supabase
    .from("categories")
    .select("*, category_translations(*), product_categories(count)")
    .order("slug");
}

/** Category id, slug and titles. `order` is the column to sort by (callers differ), or none. */
export function selectCategoryTitles(supabase: Client, order?: "slug" | "id") {
  const q = supabase.from("categories").select("id, slug, category_translations(lang_code, title)");
  return order ? q.order(order) : q;
}

export function selectAdminOrder(supabase: Client, id: string) {
  return supabase
    .from("orders")
    .select("*, order_items(*, products(slug, product_translations(lang_code,title))), coupons(code), order_admin_notes(notes)")
    .eq("id", id)
    .single();
}

export function selectProductForEdit(supabase: Client, id: string) {
  return (supabase as any).from("products")
    .select("*, product_translations(*), product_images(*), product_categories(category_id), product_variants(on_hand)")
    .eq("id", id).single();
}

export function selectProductSpecs(supabase: Client, productId: string) {
  return supabase.from("product_specs")
    .select("spec_key, spec_value, sort_order")
    .eq("product_id", productId)
    .order("sort_order");
}

/** One page (up to 1000 rows) of products for the inventory screen, ordered by id. */
export async function selectInventoryProductsPage(supabase: Client, offset: number) {
  const query: any = supabase
    .from("products")
    .select("id, slug, sku, price, brand, product_translations(lang_code, title), product_images(url, sort_order), product_categories(category_id)")
    .order("id", { ascending: true });
  const result = typeof query.range === "function" ? await query.range(offset, offset + 999) : await query;
  return { ...result, paged: typeof query.range === "function" };
}

export function selectUserRole(supabase: Client, userId: string) {
  return supabase.from("users").select("role").eq("id", userId).single();
}
