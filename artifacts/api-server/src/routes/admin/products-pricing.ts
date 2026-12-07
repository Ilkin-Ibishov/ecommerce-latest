import { productsRouter as router } from "./products-router";
import { z } from "zod";
import { requireAdmin } from "../../middlewares/requireAdmin";
import { validate } from "../../middlewares/validate";
import { UpdateProductStockSchema } from "./schemas";
import { writeAudit } from "../../lib/audit";
import { setProductStockSafe } from "../../lib/rpc";
import { callAdminRpc, isStErrorCode, mapDbError, sendDbError } from "../../lib/db-error";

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

