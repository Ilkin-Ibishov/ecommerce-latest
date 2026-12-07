import { productsRouter as router } from "./products-router";
import { z } from "zod";
import { requireAdmin } from "../../middlewares/requireAdmin";
import { enforceQuota } from "../../middlewares/enforceQuota";
import { validate } from "../../middlewares/validate";
import { CreateProductSchema, UpdateProductSchema } from "./schemas";
import { writeAudit } from "../../lib/audit";
import { callAdminRpc, isStErrorCode, mapDbError, sendDbError } from "../../lib/db-error";
import { sendProductDbError } from "./products-shared";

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

