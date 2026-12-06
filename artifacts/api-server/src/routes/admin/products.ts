import { Router, type Request, type Response } from "express";
import { storeIdOf } from "../../lib/store-scope";
import multer from "multer";
import { z } from "zod";
import { detectMimeType } from "../../lib/asset-uploader";
import { requireAdmin } from "../../middlewares/requireAdmin";
import { enforceQuota } from "../../middlewares/enforceQuota";
import { validate } from "../../middlewares/validate";
import { CreateProductSchema, UpdateProductSchema, UpdateProductStockSchema } from "./schemas";
import { writeAudit } from "../../lib/audit";
import { setProductStockSafe } from "../../lib/rpc";
import { callAdminRpc, isStErrorCode, mapDbError, sendDbError } from "../../lib/db-error";
import { escapeIlike, fetchAllPaged, quotePostgrestValue } from "../../lib/pagination";

const router = Router();
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 10 * 1024 * 1024 } });

const BUCKET = "product-images";

async function ensureBucket(admin: any) {
  const { data: buckets } = await admin.storage.listBuckets();
  if (!buckets?.find((b: any) => b.name === BUCKET)) {
    await admin.storage.createBucket(BUCKET, { public: true, fileSizeLimit: 10485760 });
  }
}

router.post("/admin/upload", requireAdmin, upload.single("file"), async (req: any, res) => {
  const ctx = { admin: req.admin!, user: req.user! };
  const file = req.file;
  if (!file) {
    res.status(400).json({ error: "No file provided" });
    return;
  }

  // SEC-007: Validate by magic bytes, not client-provided extension
  const detected = detectMimeType(file.buffer);
  if (!detected) {
    res.status(415).json({ error: "File type not supported. Accepted: JPEG, PNG, WebP, AVIF" });
    return;
  }

  const ext = detected.ext;
  const storeId = storeIdOf(req);
  const admin = req.admin!.raw; // storage call, not a table query
  await ensureBucket(admin);
  // New objects live under <store_id>/ (T2 storage policy)
  const fileName = `${storeId}/${Date.now()}-${Math.random().toString(36).slice(2)}.${ext}`;
  const { error } = await admin.storage.from(BUCKET).upload(fileName, file.buffer, {
    contentType: detected.mime, upsert: false,
  });
  if (error) {
    sendDbError(req, res, error);
    return;
  }
  const { data: { publicUrl } } = admin.storage.from(BUCKET).getPublicUrl(fileName);
  res.json({ url: publicUrl });
});

const PRODUCT_LIST_SELECT =
  "id, slug, sku, price, original_price, is_featured, is_on_sale, is_deal_of_day, brand, sort_order, product_images(url, sort_order), product_translations(lang_code, title), product_categories(category_id), product_variants(id, on_hand, is_default)" as const;

function sendProductDbError(req: Request, res: Response, err: unknown): void {
  if (err && typeof err === "object") {
    const rec = err as { code?: unknown; message?: unknown; details?: unknown };
    const code = typeof rec.code === "string" ? rec.code : "";
    const msg = `${typeof rec.message === "string" ? rec.message : ""} ${typeof rec.details === "string" ? rec.details : ""}`;
    if (code === "23505") {
      if (/products_store_slug_key|products_slug_key|\(store_id,\s*slug\)|\(slug\)/i.test(msg)) {
        res.status(409).json({ error: "This slug is already in use.", code: "products_slug_key" });
        return;
      }
      if (/products_store_sku_key|product_variants_store_sku_key|products_sku_key|product_variants_sku_key|\(store_id,\s*sku\)|\(sku\)/i.test(msg)) {
        res.status(409).json({ error: "This SKU is already in use.", code: "products_sku_key" });
        return;
      }
    }
  }
  sendDbError(req, res, err);
}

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
  product_variants?: Array<{ id: string; on_hand: number | string | null; is_default?: boolean }>;
}

export interface AdminProductListItem {
  id: string;
  slug: string;
  sku: string | null;
  price: number;
  original_price: number | null;
  on_hand: number;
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
  const variants = row.product_variants ?? [];
  const onHand = variants.reduce((sum, v) => sum + Number(v.on_hand ?? 0), 0);
  return {
    id: row.id,
    slug: row.slug,
    sku: row.sku ?? null,
    price: Number(row.price),
    original_price: row.original_price != null ? Number(row.original_price) : null,
    on_hand: onHand,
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

function getPrimaryTitle(row: AdminProductListItem): string {
  return (
    row.product_translations.find((t) => t.lang_code === "az")?.title ??
    row.product_translations[0]?.title ??
    ""
  );
}

router.get("/admin/products", requireAdmin, async (req, res): Promise<void> => {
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

  let lowStockProductIds: string[] | null = null;
  if (flag === "low_stock") {
    const { ids, error: lowErr } = await fetchLowStockProductIds(admin);
    if (lowErr) {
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
      ? "id, slug, sku, price, original_price, is_featured, is_on_sale, is_deal_of_day, brand, sort_order, product_images(url, sort_order), product_translations(lang_code, title), product_categories!inner(category_id), product_variants(id, on_hand, is_default)"
      : PRODUCT_LIST_SELECT;

  let searchOrFilter: string | null = null;
  if (q) {
    const escapedPattern = `%${escapeIlike(q)}%`;
    const quoted = quotePostgrestValue(escapedPattern);
    const [variantHits, translationHits] = await Promise.all([
      admin.from("product_variants").select("product_id").ilike("sku", escapedPattern).limit(200),
      admin.from("product_translations").select("product_id").ilike("title", escapedPattern).limit(200),
    ]);
    const extraIds = new Set<string>();
    for (const r of variantHits.data ?? []) {
      if (r.product_id) extraIds.add(r.product_id);
    }
    for (const r of translationHits.data ?? []) {
      if (r.product_id) extraIds.add(r.product_id);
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
    const items = ((data ?? []) as unknown as RawAdminProductRow[]).map(mapAdminProductRow);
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
  const paged = items.slice(offset, offset + pageSize);
  res.json({ products: paged, total, page, pageSize });
});

const uuidSchema = z.string().uuid();

async function validateCategoryIds(
  admin: NonNullable<Express.Request["admin"]>,
  categoryIds: unknown,
): Promise<string | null> {
  if (!Array.isArray(categoryIds) || categoryIds.length === 0) return null;
  const uniqueIds: string[] = [];
  for (const raw of categoryIds) {
    if (typeof raw !== "string" || !uuidSchema.safeParse(raw).success) {
      return `Invalid category_id: ${String(raw)}`;
    }
    if (!uniqueIds.includes(raw)) uniqueIds.push(raw);
  }
  const { data: existing, error } = await admin
    .from("categories")
    .select("id")
    .in("id", uniqueIds);
  if (error) return mapDbError(error).body.error;
  const found = new Set((existing ?? []).map((c) => c.id));
  const missing = uniqueIds.filter((id) => !found.has(id));
  if (missing.length > 0) {
    return `Unknown category_id(s): ${missing.join(", ")}`;
  }
  return null;
}

function validateDuplicateImageUrls(images: unknown): string | null {
  if (!Array.isArray(images) || images.length === 0) return null;
  const seen = new Set<string>();
  for (const img of images) {
    if (typeof img !== "object" || img === null || !("url" in img) || typeof img.url !== "string") {
      return "Invalid image entry";
    }
    if (seen.has(img.url)) {
      return `Duplicate image URL: ${img.url}`;
    }
    seen.add(img.url);
  }
  return null;
}

router.post("/admin/products", requireAdmin, enforceQuota("products"), validate(CreateProductSchema), async (req, res): Promise<void> => {
  const ctx = { admin: req.admin!, user: req.user! };
  const body = req.validatedBody as z.infer<typeof CreateProductSchema>;
  const { sku, slug, price, stock, initial_quantity, unit_of_measure, cost_price, track_stock, low_stock_threshold, is_featured, is_on_sale, is_deal_of_day, sort_order,
    brand, original_price, translations, images, category_ids, specs } = body;
  const admin = ctx.admin;

  const imgValidationErr = validateDuplicateImageUrls(images);
  if (imgValidationErr) {
    res.status(400).json({ error: imgValidationErr });
    return;
  }

  // Pre-validate category_ids before inserting the product
  const catValidationErr = await validateCategoryIds(admin, category_ids);
  if (catValidationErr) {
    res.status(400).json({ error: catValidationErr });
    return;
  }

  const { data: productId, error } = await callAdminRpc(admin, "admin_save_product", {
    p_product_id: null,
    p_actor_id: ctx.user.id,
    p_payload: body,
  });
  if (error || typeof productId !== "string") {
    sendProductDbError(req, res, error ?? new Error("Failed to create product"));
    return;
  }

  writeAudit({ admin, req, actorId: ctx.user.id, action: "create_product", entityType: "product", entityId: productId, details: body });
  res.status(201).json({ id: productId });
});

// Bulk product operations — MUST be registered BEFORE the /:id routes so the
// literal "bulk-flag" / "bulk" paths are matched ahead of the `:id` param route
// (otherwise `/:id` shadows them, treating "bulk-flag"/"bulk" as a product id).
const BulkFlagProductsSchema = z.object({
  ids: z.array(z.string().min(1)).min(1).max(200),
  field: z.enum(["is_featured", "is_on_sale", "is_deal_of_day"]),
  value: z.boolean(),
});

// Bulk flag update
router.patch("/admin/products/bulk-flag", requireAdmin, validate(BulkFlagProductsSchema), async (req, res): Promise<void> => {
  const ctx = { admin: req.admin!, user: req.user! };
  const { ids, field, value } = req.validatedBody as z.infer<typeof BulkFlagProductsSchema>;
  const flagPatch: { is_featured?: boolean; is_on_sale?: boolean; is_deal_of_day?: boolean } =
    field === "is_featured"
      ? { is_featured: value }
      : field === "is_on_sale"
        ? { is_on_sale: value }
        : { is_deal_of_day: value };
  const { data: updated, error } = await ctx.admin
    .from("products")
    .update(flagPatch)
    .in("id", ids)
    .select("id");

  if (error) {
    sendDbError(req, res, error);
    return;
  }

  const updatedIds = (updated ?? []).map((row) => row.id);
  if (updatedIds.length === 0) {
    res.status(404).json({ error: "No matching products found", count: 0, updatedIds: [] });
    return;
  }
  writeAudit({
    admin: ctx.admin,
    req,
    actorId: ctx.user.id,
    action: "bulk_flag_products",
    entityType: "product",
    entityId: null,
    details: { ids: updatedIds, field, value },
  });
  res.json({ success: true, count: updatedIds.length, updatedIds });
});

const BulkDeleteProductsSchema = z.object({
  ids: z.array(z.string().min(1)).min(1).max(200),
});

// Bulk delete (CAT-005: check errors per id, report deleted & failed, audit only deleted)
router.delete("/admin/products/bulk", requireAdmin, validate(BulkDeleteProductsSchema), async (req, res): Promise<void> => {
  const ctx = { admin: req.admin!, user: req.user! };
  const { ids } = req.validatedBody as z.infer<typeof BulkDeleteProductsSchema>;
  const uniqueIds = [...new Set(ids)];

  const deleted: string[] = [];
  const failed: Array<{ id: string; error: string; code?: string }> = [];

  for (const id of uniqueIds) {
    const { data, error } = await ctx.admin
      .from("products")
      .delete()
      .eq("id", id)
      .select("id");

    if (error) {
      const msg =
        error.code === "23503"
          ? "Cannot delete product because it has stock or sales history"
          : mapDbError(error).body.error;
      failed.push({ id, error: msg, code: error.code });
    } else if (!data || data.length === 0) {
      failed.push({ id, error: "Product not found", code: "NOT_FOUND" });
    } else {
      deleted.push(id);
    }
  }

  if (deleted.length > 0) {
    writeAudit({
      admin: ctx.admin,
      req,
      actorId: ctx.user.id,
      action: "bulk_delete_products",
      entityType: "product",
      entityId: null,
      details: { ids: deleted, failed_count: failed.length },
    });
  }

  if (failed.length === 0) {
    res.json({ success: true, count: deleted.length, deleted, failed: [] });
    return;
  }

  if (deleted.length === 0) {
    const hasFkConflict = failed.some((f) => f.code === "23503");
    const allNotFound = failed.every((f) => f.code === "NOT_FOUND");
    const status = hasFkConflict ? 409 : allNotFound ? 404 : 400;
    res.status(status).json({
      error: failed[0].error,
      count: 0,
      deleted: [],
      failed,
    });
    return;
  }

  res.status(207).json({
    success: false,
    error: `${failed.length} product(s) could not be deleted: ${failed[0].error}`,
    count: deleted.length,
    deleted,
    failed,
  });
});

router.patch("/admin/products/:id", requireAdmin, validate(UpdateProductSchema), async (req, res): Promise<void> => {
  const ctx = { admin: req.admin!, user: req.user! };
  const rawId = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
  const body = req.validatedBody as z.infer<typeof UpdateProductSchema>;
  const { sku, slug, price, is_featured, is_on_sale, is_deal_of_day, sort_order,
    brand, original_price, translations, images, category_ids, specs, cost_price } = body;
  const admin = ctx.admin;

  if (images !== undefined) {
    const imgValidationErr = validateDuplicateImageUrls(images);
    if (imgValidationErr) {
      res.status(400).json({ error: imgValidationErr });
      return;
    }
  }

  // CAT-007: Pre-validate category_ids BEFORE mutating or deleting any rows
  const catValidationErr = await validateCategoryIds(admin, category_ids);
  if (catValidationErr) {
    res.status(400).json({ error: catValidationErr });
    return;
  }

  const { error: updateErr } = await callAdminRpc(admin, "admin_save_product", {
    p_product_id: rawId,
    p_actor_id: ctx.user.id,
    p_payload: body,
  });

  if (updateErr) {
    if (isStErrorCode(updateErr, "ST016")) {
      res.status(404).json({ error: "Product not found" });
      return;
    }
    sendProductDbError(req, res, updateErr);
    return;
  }

  writeAudit({ admin, req, actorId: ctx.user.id, action: "update_product", entityType: "product", entityId: rawId, details: body });
  res.json({ success: true });
});

router.delete("/admin/products/:id", requireAdmin, async (req, res): Promise<void> => {
  const ctx = { admin: req.admin!, user: req.user! };
  const rawId = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
  const { data, error } = await ctx.admin
    .from("products")
    .delete()
    .eq("id", rawId)
    .select("id");

  if (error) {
    sendDbError(req, res, error, {
      fkMessage: "Cannot delete product because it has stock or sales history",
    });
    return;
  }

  if (!data || data.length === 0) {
    res.status(404).json({ error: "Product not found" });
    return;
  }

  writeAudit({ admin: ctx.admin, req, actorId: ctx.user.id, action: "delete_product", entityType: "product", entityId: rawId, details: {} });
  res.json({ success: true });
});

const UpdateProductPriceSchema = z.object({
  price: z.number().finite().positive().max(9999999),
  original_price: z.number().finite().positive().max(9999999).nullable().optional(),
  is_on_sale: z.boolean().optional(),
}).refine(
  (d) => d.original_price == null || d.original_price > d.price,
  { message: "Original price must be greater than price", path: ["original_price"] },
);

router.patch("/admin/products/:id/price", requireAdmin, validate(UpdateProductPriceSchema), async (req, res): Promise<void> => {
  const ctx = { admin: req.admin!, user: req.user! };
  const rawId = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
  const { price, original_price, is_on_sale } = req.validatedBody as z.infer<typeof UpdateProductPriceSchema>;

  const { data: updatedVars, error: varErr } = await ctx.admin
    .from("product_variants")
    .update({ price })
    .eq("product_id", rawId)
    .eq("is_default", true)
    .select("id");

  if (varErr) {
    sendDbError(req, res, varErr);
    return;
  }

  if (!updatedVars || updatedVars.length === 0) {
    res.status(404).json({ error: "Default variant not found" });
    return;
  }

  const productPatch: { price: number; original_price?: number | null; is_on_sale?: boolean } = { price };
  if (original_price !== undefined) productPatch.original_price = original_price;
  if (is_on_sale !== undefined) productPatch.is_on_sale = is_on_sale;

  const { data: updated, error: prodErr } = await ctx.admin
    .from("products")
    .update(productPatch)
    .eq("id", rawId)
    .select("id");

  if (prodErr) {
    sendDbError(req, res, prodErr);
    return;
  }

  if (!updated || updated.length === 0) {
    res.status(404).json({ error: "Product not found" });
    return;
  }

  writeAudit({
    admin: ctx.admin,
    req,
    actorId: ctx.user.id,
    action: "update_product_price",
    entityType: "product",
    entityId: rawId,
    details: productPatch,
  });

  res.json({ success: true, ...productPatch });
});

// Task 10 — Quick stock adjustment via locked set_product_stock_safe RPC (F1)
router.patch("/admin/products/:id/stock", requireAdmin, validate(UpdateProductStockSchema), async (req, res): Promise<void> => {
  const ctx = { admin: req.admin!, user: req.user! };
  const rawId = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
  const { stock, reason, note } = req.validatedBody as z.infer<typeof UpdateProductStockSchema>;

  // CAT-004: Refuse product-level absolute stock edits on multi-variant products
  const { data: variants, error: varErr } = await ctx.admin
    .from("product_variants")
    .select("id")
    .eq("product_id", rawId);

  if (varErr) {
    sendDbError(req, res, varErr);
    return;
  }
  if (!variants || variants.length === 0) {
    res.status(404).json({ error: "Product has no variants" });
    return;
  }
  if (variants.length > 1) {
    res.status(409).json({
      error: "Cannot set product-level stock on a product with multiple variants. Adjust stock per variant instead.",
    });
    return;
  }

  const { data: resultingStock, error: rpcErr } = await setProductStockSafe(
    ctx.admin,
    rawId,
    stock,
    ctx.user.id,
    reason,
    note ?? undefined
  );

  if (rpcErr) {
    const rpcError = rpcErr as { message?: string; code?: string };
    if (rpcError.code === "ST002") {
      res.status(404).json({ error: "not_found" });
      return;
    }
    sendDbError(req, res, rpcErr);
    return;
  }

  const finalStock = Number(resultingStock ?? stock);

  writeAudit({
    admin: ctx.admin,
    req,
    actorId: ctx.user.id,
    action: "adjust_stock",
    entityType: "product",
    entityId: rawId,
    details: { stock: finalStock, target: stock, reason },
  });

  res.json({ success: true, stock: finalStock });
});

// Task 10 — Duplicate product
router.post("/admin/products/:id/duplicate", requireAdmin, enforceQuota("products"), async (req, res): Promise<void> => {
  const ctx = { admin: req.admin!, user: req.user! };
  const rawId = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
  const admin = ctx.admin;
  const { data: newProductId, error } = await callAdminRpc(admin, "admin_duplicate_product", {
    p_product_id: rawId,
  });
  if (error) {
    if (isStErrorCode(error, "ST016")) {
      res.status(404).json({ error: "Product not found" });
      return;
    }
    sendProductDbError(req, res, error);
    return;
  }
  if (typeof newProductId !== "string") {
    sendProductDbError(req, res, new Error("Failed to duplicate product"));
    return;
  }

  writeAudit({ admin, req, actorId: ctx.user.id, action: "duplicate_product", entityType: "product", entityId: newProductId, details: { source_id: rawId } });
  res.status(201).json({ id: newProductId });
});

export default router;
