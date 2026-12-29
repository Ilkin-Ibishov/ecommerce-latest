import type { Request } from "express";
import { productsRouter as router } from "./products-router";
import { requireTeam, guard } from "../../middlewares/requireTeam";
import { mapDbError, sendDbError } from "../../lib/db-error";
import { escapeIlike, fetchAllPaged, quotePostgrestValue } from "../../lib/pagination";
import { reportRequestError } from "../../lib/observability";

const PRODUCT_LIST_SELECT =
  "id, slug, kind, status, sku, price, original_price, is_featured, is_on_sale, is_deal_of_day, brand, sort_order, product_images(url, sort_order), product_translations(lang_code, title), product_categories(category_id), product_variants(id, on_hand, is_default, archived_at)" as const;

async function fetchLowStockProductIds(
  admin: NonNullable<Express.Request["admin"]>,
): Promise<{ ids: string[]; error: string | null }> {
  const result: unknown = await Reflect.apply(admin.rpc, admin, [
    "get_low_stock_signals",
    { p_search: null, p_status: "low" },
  ]);
  if (typeof result !== "object" || result === null) {
    return { ids: [], error: "Unexpected response from get_low_stock_signals" };
  }
  const errVal = "error" in result ? result.error : null;
  if (typeof errVal === "object" && errVal !== null && "message" in errVal && typeof errVal.message === "string") {
    return { ids: [], error: mapDbError(errVal).body.error };
  }
  const dataVal = "data" in result ? result.data : null;
  if (!Array.isArray(dataVal)) {
    return { ids: [], error: null };
  }
  const ids = new Set<string>();
  for (const row of dataVal) {
    if (typeof row === "object" && row !== null && "product_id" in row && typeof row.product_id === "string") {
      ids.add(row.product_id);
    }
  }
  return { ids: [...ids], error: null };
}

interface RawAdminProductRow {
  id: string;
  slug: string;
  kind?: string | null;
  status?: string | null;
  sku: string | null;
  price: number;
  original_price?: number | null;
  is_featured: boolean;
  is_on_sale: boolean;
  is_deal_of_day: boolean;
  brand: string | null;
  sort_order: number;
  product_images?: Array<{ url: string; sort_order: number }>;
  product_translations?: Array<{ lang_code: string; title: string }>;
  product_categories?: Array<{ category_id: string }>;
  product_variants?: Array<{ id: string; on_hand: number | string | null; is_default?: boolean; archived_at?: string | null }>;
}

export interface AdminProductListItem {
  id: string;
  slug: string;
  /** "bundle" for a gift box (#340: its edit and copy open the gift box page), otherwise "single". */
  kind: string;
  /** #658: "active", "hidden" (off the shop window, sold at the till) or "archived" (sold nowhere). */
  status: string;
  sku: string | null;
  price: number;
  original_price: number | null;
  on_hand: number;
  reserved_quantity: number | null;
  variant_count: number;
  is_featured: boolean;
  is_on_sale: boolean;
  is_deal_of_day: boolean;
  brand: string | null;
  sort_order: number;
  product_images: Array<{ url: string; sort_order: number }>;
  product_translations: Array<{ lang_code: string; title: string }>;
  product_categories: Array<{ category_id: string }>;
}

export function mapAdminProductRow(row: RawAdminProductRow): AdminProductListItem {
  const variants = (row.product_variants ?? []).filter((v) => !v.archived_at);
  const onHand = variants.reduce((sum, v) => sum + Number(v.on_hand ?? 0), 0);
  return {
    id: row.id,
    slug: row.slug,
    kind: row.kind ?? "single",
    status: row.status ?? "active",
    sku: row.sku ?? null,
    price: Number(row.price),
    original_price: row.original_price != null ? Number(row.original_price) : null,
    on_hand: onHand,
    reserved_quantity: 0,
    variant_count: variants.length,
    is_featured: !!row.is_featured,
    is_on_sale: !!row.is_on_sale,
    is_deal_of_day: !!row.is_deal_of_day,
    brand: row.brand ?? null,
    sort_order: Number(row.sort_order ?? 0),
    product_images: row.product_images ?? [],
    product_translations: row.product_translations ?? [],
    product_categories: row.product_categories ?? [],
  };
}

async function attachReservedQuantities(
  req: Request,
  admin: NonNullable<Request["admin"]>,
  rawRows: RawAdminProductRow[],
  items: AdminProductListItem[],
): Promise<AdminProductListItem[]> {
  if (items.length === 0) return items;
  const activeVariantsByProduct = new Map<string, Set<string>>();
  for (const row of rawRows) {
    const activeIds = new Set(
      (row.product_variants ?? []).filter((v) => !v.archived_at).map((v) => v.id),
    );
    activeVariantsByProduct.set(row.id, activeIds);
  }
  const { data, error } = await admin
    .from("product_variant_availability")
    .select("product_id, variant_id, reserved_quantity")
    .in("product_id", items.map((p) => p.id));
  if (error || !Array.isArray(data)) {
    req.log.warn({ err: error }, "Failed to load reserved quantities for admin products list");
    return items.map((item) => ({ ...item, reserved_quantity: null }));
  }

  const reservedByProduct = new Map<string, number>();
  for (const row of data as Array<{ product_id?: string; variant_id?: string; reserved_quantity?: number | string | null }>) {
    if (!row.product_id || !row.variant_id) continue;
    const activeIds = activeVariantsByProduct.get(row.product_id);
    if (activeIds && !activeIds.has(row.variant_id)) continue;
    reservedByProduct.set(
      row.product_id,
      (reservedByProduct.get(row.product_id) ?? 0) + Number(row.reserved_quantity ?? 0),
    );
  }
  return items.map((item) => ({
    ...item,
    reserved_quantity: reservedByProduct.get(item.id) ?? 0,
  }));
}

function getPrimaryTitle(row: AdminProductListItem): string {
  return (
    row.product_translations.find((t) => t.lang_code === "az")?.title ??
    row.product_translations[0]?.title ??
    ""
  );
}

router.get("/admin/products", requireTeam, guard("GET /admin/products"), async (req, res): Promise<void> => {
  const admin = req.admin!;
  const rawPage = typeof req.query.page === "string" ? parseInt(req.query.page, 10) : 1;
  const rawPageSize = typeof req.query.pageSize === "string" ? parseInt(req.query.pageSize, 10) : 25;
  const page = Number.isFinite(rawPage) && rawPage >= 1 ? rawPage : 1;
  const pageSize = Number.isFinite(rawPageSize) && rawPageSize >= 1 ? Math.min(100, rawPageSize) : 25;
  const offset = (page - 1) * pageSize;

  const q = typeof req.query.q === "string" ? req.query.q.trim() : "";
  const flag = typeof req.query.flag === "string" ? req.query.flag : "";
  const cat = typeof req.query.cat === "string" ? req.query.cat.trim() : "";
  const sort = typeof req.query.sort === "string" && ["sort_order", "price", "stock", "name"].includes(req.query.sort)
    ? req.query.sort
    : "sort_order";
  const dir = req.query.dir === "desc" ? "desc" : "asc";
  // #658: by default the list shows active and hidden products; archived ones only under their own filter.
  const status = req.query.status === "archived" || req.query.status === "active" || req.query.status === "hidden"
    ? req.query.status
    : null;

  let lowStockProductIds: string[] | null = null;
  if (flag === "low_stock") {
    const { ids, error: lowErr } = await fetchLowStockProductIds(admin);
    if (lowErr) {
      reportRequestError(req, lowErr, "Failed to fetch low-stock product IDs");
      res.status(500).json({ error: lowErr });
      return;
    }
    lowStockProductIds = ids;
    if (lowStockProductIds.length === 0) {
      res.json({ products: [], total: 0, page, pageSize });
      return;
    }
  }

  const needsVariantPostProcessing =
    flag === "out_of_stock" || sort === "stock" || sort === "name";

  const selectCols =
    cat && !needsVariantPostProcessing
      ? "id, slug, kind, status, sku, price, original_price, is_featured, is_on_sale, is_deal_of_day, brand, sort_order, product_images(url, sort_order), product_translations(lang_code, title), product_categories!inner(category_id), product_variants(id, on_hand, is_default, archived_at)"
      : PRODUCT_LIST_SELECT;

  let searchOrFilter: string | null = null;
  if (q) {
    const escapedPattern = `%${escapeIlike(q)}%`;
    const quoted = quotePostgrestValue(escapedPattern);
    const [variantHits, translationHits, barcodeHits] = await Promise.all([
      admin.from("product_variants").select("product_id").ilike("sku", escapedPattern).limit(200),
      admin.from("product_translations").select("product_id").ilike("title", escapedPattern).limit(200),
      admin.from("variant_barcodes").select("product_variants!inner(product_id)").ilike("barcode", escapedPattern).limit(200),
    ]);
    const extraIds = new Set<string>();
    for (const r of variantHits.data ?? []) {
      if (r.product_id) extraIds.add(r.product_id);
    }
    for (const r of translationHits.data ?? []) {
      if (r.product_id) extraIds.add(r.product_id);
    }
    for (const r of (barcodeHits.data ?? []) as Array<{ product_variants?: { product_id?: string } }>) {
      if (r.product_variants?.product_id) extraIds.add(r.product_variants.product_id);
    }
    const clauses = [`search_text.ilike.${quoted}`, `sku.ilike.${quoted}`];
    if (extraIds.size > 0) {
      clauses.push(`id.in.(${[...extraIds].join(",")})`);
    }
    searchOrFilter = clauses.join(",");
  }

  const applyBaseFilters = (baseQuery: any) => {
    let next = baseQuery;
    if (searchOrFilter) next = next.or(searchOrFilter);
    if (flag === "featured") next = next.eq("is_featured", true);
    else if (flag === "sale") next = next.eq("is_on_sale", true);
    else if (flag === "deal") next = next.eq("is_deal_of_day", true);
    if (lowStockProductIds) next = next.in("id", lowStockProductIds);
    next = status ? next.eq("status", status) : next.in("status", ["active", "hidden"]);
    return next;
  };

  if (!needsVariantPostProcessing) {
    const dbSortCol = sort === "price" ? "price" : "sort_order";
    let query = applyBaseFilters(admin.from("products").select(selectCols, { count: "exact" }));
    if (cat) query = query.eq("product_categories.category_id", cat);
    query = query
      .order(dbSortCol, { ascending: dir === "asc" })
      .order("id", { ascending: true })
      .range(offset, offset + pageSize - 1);

    const { data, count, error } = await query;
    if (error) {
      sendDbError(req, res, error);
      return;
    }
    const rawRows = (data ?? []) as unknown as RawAdminProductRow[];
    const items = await attachReservedQuantities(req, admin, rawRows, rawRows.map(mapAdminProductRow));
    res.json({ products: items, total: count ?? items.length, page, pageSize });
    return;
  }

  const { data, error } = await fetchAllPaged<RawAdminProductRow>(async (from, to) => {
    let query = applyBaseFilters(admin.from("products").select(selectCols));
    return await query
      .order("sort_order", { ascending: true })
      .order("id", { ascending: true })
      .range(from, to);
  });
  if (error) {
    sendDbError(req, res, error);
    return;
  }

  let items = data.map(mapAdminProductRow);

  if (cat) {
    items = items.filter((p) => p.product_categories.some((pc) => pc.category_id === cat));
  }
  if (flag === "out_of_stock") {
    items = items.filter((p) => p.on_hand <= 0);
  }

  items.sort((a, b) => {
    let cmp = 0;
    if (sort === "stock") cmp = a.on_hand - b.on_hand;
    else if (sort === "price") cmp = a.price - b.price;
    else if (sort === "name") cmp = getPrimaryTitle(a).localeCompare(getPrimaryTitle(b));
    else cmp = a.sort_order - b.sort_order;
    if (cmp !== 0) return dir === "asc" ? cmp : -cmp;
    return a.id.localeCompare(b.id);
  });

  const total = items.length;
  const paged = await attachReservedQuantities(req, admin, data, items.slice(offset, offset + pageSize));
  res.json({ products: paged, total, page, pageSize });
});

