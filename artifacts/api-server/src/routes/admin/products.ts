import { Router } from "express";
import multer from "multer";
import { z } from "zod";
import { getAdminSupabase } from "../../lib/supabase";
import { detectMimeType } from "../../lib/asset-uploader";
import { requireAdmin } from "../../middlewares/requireAdmin";
import { enforceQuota } from "../../middlewares/enforceQuota";
import { validate } from "../../middlewares/validate";
import { CreateProductSchema, UpdateProductSchema } from "./schemas";
import { writeAudit } from "../../lib/audit";
import { setProductStockSafe } from "../../lib/rpc";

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
  const admin = getAdminSupabase();
  await ensureBucket(admin);
  const fileName = `${Date.now()}-${Math.random().toString(36).slice(2)}.${ext}`;
  const { error } = await admin.storage.from(BUCKET).upload(fileName, file.buffer, {
    contentType: detected.mime, upsert: false,
  });
  if (error) {
    res.status(500).json({ error: error.message });
    return;
  }
  const { data: { publicUrl } } = admin.storage.from(BUCKET).getPublicUrl(fileName);
  res.json({ url: publicUrl });
});

interface LowStockRpcClient {
  rpc(
    fn: "get_low_stock_signals",
    args: { p_search: string | null; p_status: string | null },
  ): Promise<{ data: Array<{ product_id: string }> | null; error: { message: string } | null }>;
}

interface RawAdminProductRow {
  id: string;
  slug: string;
  sku: string | null;
  price: number;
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
    const rpcClient = admin as unknown as LowStockRpcClient;
    const { data: lowRows, error: lowErr } = await rpcClient.rpc("get_low_stock_signals", {
      p_search: null,
      p_status: "low",
    });
    if (lowErr) {
      res.status(500).json({ error: lowErr.message });
      return;
    }
    lowStockProductIds = [...new Set((lowRows ?? []).map((r) => r.product_id))];
    if (lowStockProductIds.length === 0) {
      res.json({ products: [], total: 0, page, pageSize });
      return;
    }
  }

  const selectCols =
    "id, slug, sku, price, is_featured, is_on_sale, is_deal_of_day, brand, sort_order, product_images(url, sort_order), product_translations(lang_code, title), product_categories(category_id), product_variants(id, on_hand, is_default)";

  const needsVariantPostProcessing =
    Boolean(cat) || flag === "out_of_stock" || sort === "stock" || sort === "name";

  let query = admin.from("products").select(selectCols, { count: "exact" });

  if (q) query = query.ilike("search_text", `%${q}%`);
  if (flag === "featured") query = query.eq("is_featured", true);
  else if (flag === "sale") query = query.eq("is_on_sale", true);
  else if (flag === "deal") query = query.eq("is_deal_of_day", true);
  if (lowStockProductIds) query = query.in("id", lowStockProductIds);

  if (!needsVariantPostProcessing) {
    const dbSortCol = sort === "price" ? "price" : "sort_order";
    query = query
      .order(dbSortCol, { ascending: dir === "asc" })
      .order("id", { ascending: true })
      .range(offset, offset + pageSize - 1);

    const { data, count, error } = await query;
    if (error) {
      res.status(500).json({ error: error.message });
      return;
    }
    const items = ((data ?? []) as unknown as RawAdminProductRow[]).map(mapAdminProductRow);
    res.json({ products: items, total: count ?? items.length, page, pageSize });
    return;
  }

  query = query.order("sort_order", { ascending: true }).order("id", { ascending: true });
  const { data, error } = await query;
  if (error) {
    res.status(500).json({ error: error.message });
    return;
  }

  let items = ((data ?? []) as unknown as RawAdminProductRow[]).map(mapAdminProductRow);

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

router.post("/admin/products", requireAdmin, enforceQuota("products"), validate(CreateProductSchema), async (req, res) => {
  const ctx = { admin: req.admin!, user: req.user! };
  const { sku, slug, price, stock, initial_quantity, unit_of_measure, cost_price, is_featured, is_on_sale, is_deal_of_day, sort_order,
    brand, original_price, translations, images, category_ids, specs } = req.body;
  const admin = ctx.admin;

  const { data: product, error } = await (admin as any).from("products")
    .insert({
      sku: sku ?? null, slug, price, stock: 0,
      is_featured: !!is_featured, is_on_sale: !!is_on_sale, is_deal_of_day: !!is_deal_of_day,
      sort_order: sort_order ?? 0,
      brand: brand ?? null,
      original_price: original_price ?? null,
    })
    .select("id").single();
  if (error) return res.status(400).json({ error: error.message });

  // Create default variant for the new product (design §1, §3)
  const { data: variant } = await (admin as any).from("product_variants").insert({
    product_id: product.id,
    sku: sku ?? null,
    price,
    on_hand: 0,
    unit_of_measure: unit_of_measure || "pcs",
    track_stock: req.body.track_stock !== undefined ? !!req.body.track_stock : true,
    low_stock_threshold: typeof req.body.low_stock_threshold === "number" && req.body.low_stock_threshold >= 0 ? req.body.low_stock_threshold : null,
    is_default: true,
    sort_order: 0,
  }).select("id").single();

  if (variant) {
    await (admin as any).from("variant_costs").insert({
      variant_id: variant.id,
      cost_price: typeof cost_price === "number" && cost_price >= 0 ? cost_price : 0,
    });

    const openingQty = initial_quantity ?? stock ?? 0;
    if (openingQty > 0) {
      await (admin as any).from("stock_movements").insert({
        variant_id: variant.id,
        quantity_delta: openingQty,
        reason: "opening_balance",
        reference_type: "manual",
        actor_id: ctx.user.id,
        note: "Initial product creation opening balance",
      });
    }
  }

  if (translations?.length) {
    await (admin as any).from("product_translations").insert(translations.map((t: any) => ({ ...t, product_id: product.id })));
  }
  if (images?.length) {
    await (admin as any).from("product_images").insert(images.map((img: any, i: number) => ({ product_id: product.id, url: img.url, alt_text: img.alt_text ?? null, sort_order: i })));
  }
  if (category_ids?.length) {
    await (admin as any).from("product_categories").insert(category_ids.map((cat_id: string) => ({ product_id: product.id, category_id: cat_id })));
  }
  if (specs?.length) {
    await (admin as any).from("product_specs").insert(specs.map((s: any) => ({ product_id: product.id, spec_key: s.spec_key, spec_value: s.spec_value, sort_order: s.sort_order ?? 0 })));
  }
  writeAudit({ admin, req, actorId: ctx.user.id, action: "create_product", entityType: "product", entityId: product.id, details: req.body });
  return res.status(201).json({ id: product.id });
});

// Bulk product operations — MUST be registered BEFORE the /:id routes so the
// literal "bulk-flag" / "bulk" paths are matched ahead of the `:id` param route
// (otherwise `/:id` shadows them, treating "bulk-flag"/"bulk" as a product id).
// Bulk flag update
router.patch("/admin/products/bulk-flag", requireAdmin, async (req, res) => {
  const ctx = { admin: req.admin!, user: req.user! };
  const { ids, field, value } = req.body as { ids: string[]; field: string; value: boolean };
  const VALID_FIELDS = ["is_featured", "is_on_sale", "is_deal_of_day"];
  if (!Array.isArray(ids) || ids.length === 0) return res.status(400).json({ error: "ids array required" });
  if (!VALID_FIELDS.includes(field)) return res.status(400).json({ error: "Invalid field" });
  await (ctx.admin as any).from("products").update({ [field]: !!value }).in("id", ids);
  writeAudit({ admin: ctx.admin, req, actorId: ctx.user.id, action: "bulk_flag_products", entityType: "product", entityId: null, details: { ids, field, value } });
  return res.json({ success: true, count: ids.length });
});

const BulkDeleteProductsSchema = z.object({
  ids: z.array(z.string().min(1)).min(1),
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
          : error.message;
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

router.patch("/admin/products/:id", requireAdmin, validate(UpdateProductSchema), async (req, res) => {
  const ctx = { admin: req.admin!, user: req.user! };
  const { id } = req.params;
  const { sku, slug, price, stock, is_featured, is_on_sale, is_deal_of_day, sort_order,
    brand, original_price, translations, images, category_ids, specs, cost_price } = req.body;
  const admin = ctx.admin;

  // Note: stock is NEVER updated directly on edit (design §4 item 6)
  await (admin as any).from("products").update({
    sku: sku ?? null, slug, price,
    is_featured: !!is_featured, is_on_sale: !!is_on_sale, is_deal_of_day: !!is_deal_of_day,
    sort_order: sort_order ?? 0,
    brand: brand ?? null,
    original_price: original_price ?? null,
  }).eq("id", id);

  // Sync default variant price, sku, and guarantee variant_costs row lifecycle (F6)
  const { data: defaultVar } = await (admin as any)
    .from("product_variants")
    .select("id")
    .eq("product_id", id)
    .eq("is_default", true)
    .maybeSingle();

  if (defaultVar) {
    if (price !== undefined || sku !== undefined) {
      const varUpdate: Record<string, unknown> = {};
      if (price !== undefined) varUpdate.price = price;
      if (sku !== undefined) varUpdate.sku = sku ?? null;
      await (admin as any).from("product_variants").update(varUpdate).eq("id", defaultVar.id);
    }

    if (cost_price !== undefined) {
      await (admin as any).from("variant_costs").upsert(
        {
          variant_id: defaultVar.id,
          cost_price: typeof cost_price === "number" && cost_price >= 0 ? cost_price : 0,
        },
        { onConflict: "variant_id" }
      );
    } else {
      // Guarantee variant_costs row existence even if cost_price was omitted in request
      const { data: existingCost } = await (admin as any)
        .from("variant_costs")
        .select("variant_id")
        .eq("variant_id", defaultVar.id)
        .maybeSingle();

      if (!existingCost) {
        await (admin as any).from("variant_costs").insert({
          variant_id: defaultVar.id,
          cost_price: 0,
        });
      }
    }
  }

  await (admin as any).from("product_translations").delete().eq("product_id", id);
  if (translations?.length) await (admin as any).from("product_translations").insert(translations.map((t: any) => ({ ...t, product_id: id })));

  if (Object.prototype.hasOwnProperty.call(req.body, "images") && images !== undefined) {
    await (admin as any).from("product_images").delete().eq("product_id", id);
    if (images?.length) await (admin as any).from("product_images").insert(images.map((img: any, i: number) => ({ product_id: id, url: img.url, alt_text: img.alt_text ?? null, sort_order: i })));
  }

  await (admin as any).from("product_categories").delete().eq("product_id", id);
  if (category_ids?.length) await (admin as any).from("product_categories").insert(category_ids.map((cat_id: string) => ({ product_id: id, category_id: cat_id })));

  await (admin as any).from("product_specs").delete().eq("product_id", id);
  if (specs?.length) await (admin as any).from("product_specs").insert(specs.map((s: any) => ({ product_id: id, spec_key: s.spec_key, spec_value: s.spec_value, sort_order: s.sort_order ?? 0 })));

  writeAudit({ admin, req, actorId: ctx.user.id, action: "update_product", entityType: "product", entityId: id as string, details: req.body });
  return res.json({ success: true });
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
    if (error.code === "23503") {
      res.status(409).json({ error: "Cannot delete product because it has stock or sales history" });
      return;
    }
    const status = error.code === "22P02" ? 400 : 500;
    res.status(status).json({ error: error.message });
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
  price: z.number().finite().min(0).max(9999999),
});

router.patch("/admin/products/:id/price", requireAdmin, validate(UpdateProductPriceSchema), async (req, res): Promise<void> => {
  const ctx = { admin: req.admin!, user: req.user! };
  const rawId = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
  const { price } = req.validatedBody as z.infer<typeof UpdateProductPriceSchema>;

  const { data: updated, error: prodErr } = await ctx.admin
    .from("products")
    .update({ price })
    .eq("id", rawId)
    .select("id");

  if (prodErr) {
    const status = prodErr.code === "22P02" ? 400 : 500;
    res.status(status).json({ error: prodErr.message });
    return;
  }

  if (!updated || updated.length === 0) {
    res.status(404).json({ error: "Product not found" });
    return;
  }

  const { error: varErr } = await ctx.admin
    .from("product_variants")
    .update({ price })
    .eq("product_id", rawId)
    .eq("is_default", true);

  if (varErr) {
    res.status(500).json({ error: varErr.message });
    return;
  }

  writeAudit({
    admin: ctx.admin,
    req,
    actorId: ctx.user.id,
    action: "update_product_price",
    entityType: "product",
    entityId: rawId,
    details: { price },
  });

  res.json({ success: true, price });
});

// Task 10 — Quick stock adjustment via locked set_product_stock_safe RPC (F1)
router.patch("/admin/products/:id/stock", requireAdmin, async (req, res): Promise<void> => {
  const ctx = { admin: req.admin!, user: req.user! };
  const rawId = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
  const { stock, reason, note } = req.body;
  if (typeof stock !== "number" || stock < 0 || !Number.isInteger(stock)) {
    res.status(400).json({ error: "stock must be a non-negative integer" });
    return;
  }

  // CAT-004: Refuse product-level absolute stock edits on multi-variant products
  const { data: variants, error: varErr } = await ctx.admin
    .from("product_variants")
    .select("id")
    .eq("product_id", rawId);

  if (varErr) {
    const status = varErr.code === "22P02" ? 400 : 500;
    res.status(status).json({ error: varErr.message });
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
    note
  );

  if (rpcErr) {
    const rpcError = rpcErr as { message?: string; code?: string };
    const message = rpcError.message || "Failed to set product stock";
    const status = rpcError.code === "ST002" ? 404 : 400;
    res.status(status).json({ error: message });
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
router.post("/admin/products/:id/duplicate", requireAdmin, async (req, res) => {
  const ctx = { admin: req.admin!, user: req.user! };
  const rawId = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
  const admin = ctx.admin;
  const [productRes, specsRes] = await Promise.all([
    (admin as any).from("products").select("*, product_translations(*), product_images(*), product_categories(category_id)").eq("id", rawId).single(),
    (admin as any).from("product_specs").select("spec_key, spec_value, sort_order").eq("product_id", rawId).order("sort_order"),
  ]);
  if (!productRes.data) return res.status(404).json({ error: "Product not found" });
  const src = productRes.data;
  const newSlug = `${src.slug}-copy-${Date.now()}`;
  const { data: newProduct, error } = await (admin as any).from("products").insert({
    sku: src.sku ? `${src.sku}-COPY` : null, slug: newSlug, price: src.price,
    stock: 0, is_featured: false, is_on_sale: src.is_on_sale, is_deal_of_day: false,
    sort_order: src.sort_order, brand: src.brand, original_price: src.original_price,
  }).select("id").single();
  if (error) return res.status(400).json({ error: error.message });

  // Create default variant for duplicated product
  const { data: dupVariant } = await (admin as any).from("product_variants").insert({
    product_id: newProduct.id,
    sku: src.sku ? `${src.sku}-COPY` : null,
    price: src.price,
    on_hand: 0,
    unit_of_measure: "pcs",
    is_default: true,
    sort_order: 0,
  }).select("id").single();

  if (dupVariant) {
    await (admin as any).from("variant_costs").insert({
      variant_id: dupVariant.id,
      cost_price: 0,
    });
  }
  if (src.product_translations?.length) {
    await (admin as any).from("product_translations").insert(src.product_translations.map((t: any) => ({ product_id: newProduct.id, lang_code: t.lang_code, title: `${t.title} (copy)`, description: t.description })));
  }
  if (src.product_images?.length) {
    await (admin as any).from("product_images").insert(src.product_images.map((img: any, i: number) => ({ product_id: newProduct.id, url: img.url, alt_text: img.alt_text, sort_order: i })));
  }
  if (src.product_categories?.length) {
    await (admin as any).from("product_categories").insert(src.product_categories.map((pc: any) => ({ product_id: newProduct.id, category_id: pc.category_id })));
  }
  if (specsRes.data?.length) {
    await (admin as any).from("product_specs").insert(specsRes.data.map((s: any) => ({ product_id: newProduct.id, spec_key: s.spec_key, spec_value: s.spec_value, sort_order: s.sort_order })));
  }
  writeAudit({ admin, req, actorId: ctx.user.id, action: "duplicate_product", entityType: "product", entityId: newProduct.id, details: { source_id: rawId } });
  return res.status(201).json({ id: newProduct.id });
});

export default router;
