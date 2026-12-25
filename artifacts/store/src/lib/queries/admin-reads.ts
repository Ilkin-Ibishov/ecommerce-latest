import type { createClient } from "@/lib/supabase/client";

/**
 * Admin-side Supabase reads (audit D6, issue #153). Pages and their hooks call these instead of
 * `supabase.from(...)`, so the table, select string and filters live in one place.
 * Each function returns the awaited query result unchanged, so callers keep their own error handling.
 */
type Client = ReturnType<typeof createClient>;

export function selectAdminBanners(supabase: Client) {
  return (supabase as any).from("banners").select("*").order("sort_order").order("id", { ascending: true });
}

export async function selectAuditLog(
  supabase: Client,
  opts: {
    /** One action, or the actions of an area (#654); null or empty for all. */
    actions?: readonly string[] | null;
    /** Legacy single-action filter. */
    action?: string;
    actorId?: string | null;
    /** Redesign: part of the saved name (product, order number, supplier…). */
    search?: string;
    fromIso: string | null;
    toIso: string | null;
    offset: number;
    limit: number;
  },
) {
  let query = supabase.from("audit_log")
    .select("*, users(full_name)", { count: "exact" })
    .order("created_at", { ascending: false })
    .order("id", { ascending: false });
  // An empty list means a filter that matches no action (e.g. a quick filter outside the chosen topic): no rows.
  if (opts.actions && opts.actions.length > 0) query = query.in("action", [...opts.actions]);
  else if (opts.actions && opts.actions.length === 0) query = query.eq("action", "__none__");
  else if (opts.action) query = query.eq("action", opts.action);
  const search = opts.search?.trim().replace(/[%_,()\\]/g, " ").trim();
  if (search) query = query.ilike("changes->>label", `%${search}%`);
  if (opts.actorId) query = query.eq("actor_id", opts.actorId);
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

/** S12c: categories for the product form's choice, with parent and manual order ("Main > Sub" labels). */
export function selectCategoryOptions(supabase: Client) {
  return supabase.from("categories").select("id, slug, parent_id, position, category_translations(lang_code, title)").order("slug");
}

/** S12c: head counts of products and of category links, for the "products without a category" notice. */
export function countProductsAndCategoryLinks(supabase: Client) {
  return Promise.all([
    supabase.from("products").select("id", { count: "exact", head: true }),
    supabase.from("product_categories").select("product_id", { count: "exact", head: true }),
  ]);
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

/** #497: why and by whom an order was cancelled; only the owner reads it (RLS). */
export function selectOrderCancellation(supabase: Client, orderId: string) {
  return supabase.from("order_cancellations").select("reason, cancelled_by_role").eq("order_id", orderId).maybeSingle();
}

export function selectProductForEdit(supabase: Client, id: string) {
  return (supabase as any).from("products")
    .select("*, product_translations(*), product_images(*), product_categories(category_id), product_variants(id, on_hand, is_default, variant_barcodes(barcode, source, is_primary))")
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

const BANNER_PRODUCT_PAGE_SIZE = 1000;

export async function selectBannerProductOptions(supabase: Client) {
  const allRows: Array<{
    id: string;
    slug: string;
    product_translations: Array<{ lang_code: string; title: string }> | null;
  }> = [];

  for (let offset = 0; ; offset += BANNER_PRODUCT_PAGE_SIZE) {
    const query = supabase
      .from("products")
      .select("id, slug, product_translations(lang_code, title)")
      .eq("status", "active")
      .order("slug", { ascending: true })
      .order("id", { ascending: true });
    const result = typeof query.range === "function"
      ? await query.range(offset, offset + BANNER_PRODUCT_PAGE_SIZE - 1)
      : await query;
    if (result.error) return { data: null, error: result.error };
    const batch = result.data ?? [];
    allRows.push(...batch);
    if (typeof query.range !== "function" || batch.length < BANNER_PRODUCT_PAGE_SIZE) {
      return { data: allRows, error: null };
    }
  }
}

export function selectUserRole(supabase: Client, userId: string) {
  return supabase.from("users").select("role, full_name, phone").eq("id", userId).single();
}

/** #504: an order's address changes, newest first (staff and owner read them through RLS). */
export function selectOrderAddressChanges(supabase: Client, orderId: string) {
  return supabase
    .from("order_address_changes")
    .select("id, kind, reason, old_value, new_value, changed_at")
    .eq("order_id", orderId)
    .order("changed_at", { ascending: false });
}
