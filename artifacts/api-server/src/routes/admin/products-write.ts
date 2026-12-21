import { productsRouter as router } from "./products-router";
import { z } from "zod";
import { requireTeam, guard } from "../../middlewares/requireTeam";
import { validate } from "../../middlewares/validate";
import { UpdateProductSchema } from "./schemas";
import { writeAudit } from "../../lib/audit";
import { callAdminRpc, isStErrorCode, mapDbError, sendDbError } from "../../lib/db-error";
import { isProductHistoryRefusal, PRODUCT_HAS_HISTORY, sendProductDbError, validateCategoryIds, validateDuplicateImageUrls } from "./products-shared";
import { param } from "../../lib/param";
import { correctCostIfChanged } from "../../lib/inventory/variant-cost";

router.patch("/admin/products/:id", requireTeam, guard("PATCH /admin/products/:id"), validate(UpdateProductSchema), async (req, res): Promise<void> => {
  const ctx = { admin: req.admin!, user: req.user! };
  const rawId = param(req, "id");
  const body = req.validatedBody as z.infer<typeof UpdateProductSchema>;
  const { sku, slug, price, is_featured, is_on_sale, is_deal_of_day, sort_order,
    brand, original_price, translations, images, category_ids, specs, cost_price, cost_is_free, cost_note } = body;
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

  // admin_save_product no longer writes the cost; a changed cost is an owner correction (S3 AC7).
  if (typeof cost_price === "number") {
    const { data: dv, error: dvErr } = await admin
      .from("product_variants").select("id").eq("product_id", rawId).eq("is_default", true).maybeSingle();
    const corrected = dvErr || !dv
      ? { error: dvErr ?? new Error("Default variant not found") }
      : await correctCostIfChanged(admin, dv.id, cost_price, cost_note, ctx.user.id, cost_is_free === true);
    if (corrected.error) {
      sendDbError(req, res, corrected.error);
      return;
    }
  }

  writeAudit({ admin, req, actorId: ctx.user.id, action: "update_product", entityType: "product", entityId: rawId, details: body });
  res.json({ success: true });
});

router.delete("/admin/products/:id", requireTeam, guard("DELETE /admin/products/:id"), async (req, res): Promise<void> => {
  const ctx = { admin: req.admin!, user: req.user! };
  const rawId = param(req, "id");
  const { data, error } = await ctx.admin
    .from("products")
    .delete()
    .eq("id", rawId)
    .select("id");

  if (error) {
    if (isProductHistoryRefusal(error)) {
      res.status(409).json({ error: PRODUCT_HAS_HISTORY });
      return;
    }
    sendDbError(req, res, error);
    return;
  }

  if (!data || data.length === 0) {
    res.status(404).json({ error: "Product not found" });
    return;
  }

  writeAudit({ admin: ctx.admin, req, actorId: ctx.user.id, action: "delete_product", entityType: "product", entityId: rawId, details: {} });
  res.json({ success: true });
});

