import { productsRouter as router } from "./products-router";
import { z } from "zod";
import { can, requireTeam, guard } from "../../middlewares/requireTeam";
import { enforceQuota } from "../../middlewares/enforceQuota";
import { validate } from "../../middlewares/validate";
import { CreateProductSchema } from "./schemas";
import { writeAudit } from "../../lib/audit";
import { captureServerEvent } from "../../lib/posthog";
import { callAdminRpc } from "../../lib/db-error";
import { detectBarcodeSource } from "../../lib/barcode-lookup";
import { applyProductMatrixVariants, validateMatrixPayload } from "../../lib/inventory/product-create-variants";
import { sendProductDbError, validateCategoryIds, validateDuplicateImageUrls } from "./products-shared";

router.post("/admin/products", requireTeam, guard("POST /admin/products"), enforceQuota("products"), validate(CreateProductSchema), async (req, res): Promise<void> => {
  const ctx = { admin: req.admin!, user: req.user! };
  const body = req.validatedBody as z.infer<typeof CreateProductSchema>;
  const { images, category_ids, option_types, variants, ...baseBody } = body;
  const admin = ctx.admin;
  const hasMatrix = Array.isArray(variants) && variants.length > 0;
  const hasOptionTypes = Array.isArray(option_types) && option_types.length > 0;

  if (hasOptionTypes && !hasMatrix) {
    res.status(400).json({ error: "Variants are required when option_types are provided.", code: "variants_required" });
    return;
  }

  if (hasMatrix && !(can(req, "products.manage") && can(req, "money.view"))) {
    res.status(403).json({ error: "missing_permission" });
    return;
  }

  let validatedOptionTypes: Array<{ name: string; values: string[] }> = [];
  if (hasMatrix) {
    const checked = validateMatrixPayload(option_types ?? [], variants);
    if (!checked.ok) {
      res.status(checked.status).json({ error: checked.message, code: checked.code });
      return;
    }
    validatedOptionTypes = checked.optionTypes;
    const firstPrice = variants[0]!.price;
    // H-1: re-validate sale/original price rules against the effective default variant price.
    if (body.original_price != null && body.original_price <= firstPrice) {
      res.status(400).json({ error: "Original price must be greater than price", code: "invalid_original_price" });
      return;
    }
    if (body.is_on_sale && (body.original_price == null || body.original_price <= firstPrice)) {
      res.status(400).json({ error: "Original price is required when product is on sale", code: "original_price_required" });
      return;
    }
  }

  const imgValidationErr = validateDuplicateImageUrls(images);
  if (imgValidationErr) {
    res.status(400).json({ error: imgValidationErr });
    return;
  }

  const catValidationErr = await validateCategoryIds(admin, category_ids);
  if (catValidationErr) {
    res.status(400).json({ error: catValidationErr });
    return;
  }

  const first = hasMatrix ? variants[0]! : null;
  const firstBarcode = first?.barcode?.trim() || null;
  const rpcPayload = first
    ? {
        ...baseBody,
        images,
        category_ids,
        sku: first.sku?.trim() || null,
        barcode: firstBarcode,
        barcode_source: firstBarcode ? detectBarcodeSource(firstBarcode) : null,
        price: first.price,
        cost_price: first.cost_price,
        cost_is_free: first.cost_price === 0 && first.cost_is_free === true,
        track_stock: first.track_stock !== false,
        unit_of_measure: first.unit_of_measure?.trim() || body.unit_of_measure || "pcs",
        stock: 0,
        initial_quantity: 0,
      }
    : { ...baseBody, images, category_ids };

  const { data: productId, error } = await callAdminRpc(admin, "admin_save_product", {
    p_product_id: null,
    p_actor_id: ctx.user.id,
    p_payload: rpcPayload,
  });
  if (error || typeof productId !== "string") {
    sendProductDbError(req, res, error ?? new Error("Failed to create product"));
    return;
  }

  if (hasMatrix) {
    const matrixRes = await applyProductMatrixVariants(admin, productId, validatedOptionTypes, variants, ctx.user.id);
    if (!matrixRes.ok) {
      if (matrixRes.canCleanupProduct) {
        const { error: cleanupErr } = await admin.from("products").delete().eq("id", productId);
        if (cleanupErr) {
          req.log.error({ err: cleanupErr, product_id: productId }, "failed_to_cleanup_partial_product");
        }
      } else {
        req.log.error({ err: matrixRes.error, product_id: productId }, "partial_matrix_product_requires_review");
      }
      sendProductDbError(req, res, matrixRes.error);
      return;
    }
  }

  const effectiveDetails = hasMatrix ? { ...rpcPayload, option_types: validatedOptionTypes, variants } : body;
  writeAudit({ admin, req, actorId: ctx.user.id, action: "create_product", entityType: "product", entityId: productId, details: effectiveDetails });
  captureServerEvent({
    distinctId: ctx.user.id,
    event: "product_created",
    storeId: req.store?.id,
    properties: {
      product_id: productId,
      track_stock: hasMatrix ? variants.some((v) => v.track_stock !== false) : body.track_stock !== false,
      variant_count: hasMatrix ? variants.length : 1,
    },
  });
  res.status(201).json({ id: productId });
});
