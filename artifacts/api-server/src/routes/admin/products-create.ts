import { productsRouter as router } from "./products-router";
import { z } from "zod";
import { can, requireTeam, guard } from "../../middlewares/requireTeam";
import { enforceQuota } from "../../middlewares/enforceQuota";
import { validate } from "../../middlewares/validate";
import { CreateProductSchema } from "./schemas";
import { writeAudit } from "../../lib/audit";
import { captureServerEvent } from "../../lib/posthog";
import { callAdminRpc } from "../../lib/db-error";
import { applyProductMatrixVariants, validateMatrixPayload } from "../../lib/inventory/product-create-variants";
import { sendBarcodeConflictIfDuplicate, sendProductDbError, validateCategoryIds, validateDuplicateImageUrls } from "./products-shared";

router.post("/admin/products", requireTeam, guard("POST /admin/products"), enforceQuota("products"), validate(CreateProductSchema), async (req, res): Promise<void> => {
  const ctx = { admin: req.admin!, user: req.user! };
  const body = req.validatedBody as z.infer<typeof CreateProductSchema>;
  const { images, category_ids, track_stock, option_types, variants } = body;
  const admin = ctx.admin;
  const hasMatrix = Array.isArray(variants) && variants.length > 0;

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
  }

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

  // When creating matrix variants, derive row 0 onto the default variant and defer opening stock until all rows succeed.
  const first = hasMatrix ? variants[0]! : null;
  const rpcPayload = first
    ? {
        ...body,
        sku: first.sku?.trim() || null,
        barcode: first.barcode?.trim() || null,
        price: first.price,
        cost_price: first.cost_price,
        cost_is_free: first.cost_is_free === true,
        track_stock: first.track_stock !== false,
        unit_of_measure: first.unit_of_measure?.trim() || body.unit_of_measure || "pcs",
        stock: 0,
        initial_quantity: 0,
      }
    : body;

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
        await admin.from("products").delete().eq("id", productId);
      }
      if (sendBarcodeConflictIfDuplicate(res, matrixRes.error)) return;
      sendProductDbError(req, res, matrixRes.error);
      return;
    }
  }

  writeAudit({ admin, req, actorId: ctx.user.id, action: "create_product", entityType: "product", entityId: productId, details: body });
  captureServerEvent({
    distinctId: ctx.user.id,
    event: "product_created",
    storeId: req.store?.id,
    properties: { product_id: productId, track_stock: track_stock !== false, variant_count: hasMatrix ? variants.length : 1 },
  });
  res.status(201).json({ id: productId });
});
