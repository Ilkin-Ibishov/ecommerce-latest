import { productsRouter as router } from "./products-router";
import { z } from "zod";
import { requireTeam, guard } from "../../middlewares/requireTeam";
import { enforceQuota } from "../../middlewares/enforceQuota";
import { validate } from "../../middlewares/validate";
import { CreateProductSchema } from "./schemas";
import { writeAudit } from "../../lib/audit";
import { captureServerEvent } from "../../lib/posthog";
import { callAdminRpc } from "../../lib/db-error";
import { sendProductDbError, validateCategoryIds, validateDuplicateImageUrls } from "./products-shared";

router.post("/admin/products", requireTeam, guard("POST /admin/products"), enforceQuota("products"), validate(CreateProductSchema), async (req, res): Promise<void> => {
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
  captureServerEvent({
    distinctId: ctx.user.id,
    event: "product_created",
    storeId: req.store?.id,
    properties: { product_id: productId, track_stock: track_stock !== false },
  });
  res.status(201).json({ id: productId });
});
