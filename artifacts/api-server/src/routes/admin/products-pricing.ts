import { productsRouter as router } from "./products-router";
import { z } from "zod";
import { requireTeam, guard } from "../../middlewares/requireTeam";
import { validate } from "../../middlewares/validate";
import { UpdateProductStockSchema } from "./schemas";
import { UpdateProductPriceBody } from "@workspace/api-zod";
import { writeAudit } from "../../lib/audit";
import { auditDiff } from "../../lib/audit-diff";
import { auditRead } from "../../lib/audit-label";
import { setProductStockSafe } from "../../lib/rpc";
import { callAdminRpc, isStErrorCode, mapDbError, sendDbError } from "../../lib/db-error";
import { param } from "../../lib/param";
import { variantHasCost, writeOffNote, type VariantCostRow } from "../../services/stock-adjust";

const UpdateProductPriceSchema = UpdateProductPriceBody.refine(
  (d) => d.original_price == null || d.original_price > d.price,
  { message: "Original price must be greater than price", path: ["original_price"] },
);

router.patch("/admin/products/:id/price", requireTeam, guard("PATCH /admin/products/:id/price"), validate(UpdateProductPriceSchema), async (req, res): Promise<void> => {
  const ctx = { admin: req.admin!, user: req.user! };
  const rawId = param(req, "id");
  const { price, original_price, is_on_sale } = req.validatedBody as z.infer<typeof UpdateProductPriceSchema>;

  // #651: the log keeps the price before the change, not only the new one.
  const before = await auditRead<Record<string, unknown>>(() =>
    ctx.admin.from("products").select("price, original_price, is_on_sale").eq("id", rawId).maybeSingle());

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
  // #785: the variant write above lets the database end a sale whose old "was" price is now too low; a new
  // original_price sent without is_on_sale keeps the sale state the product had.
  else if (original_price != null && typeof before?.is_on_sale === "boolean") productPatch.is_on_sale = before.is_on_sale;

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
    details: { changes: auditDiff(before, productPatch) },
  });

  res.json({ success: true, ...productPatch });
});

// Task 10 — Quick stock adjustment via locked set_product_stock_safe RPC (F1)
router.patch("/admin/products/:id/stock", requireTeam, guard("PATCH /admin/products/:id/stock"), validate(UpdateProductStockSchema), async (req, res): Promise<void> => {
  const ctx = { admin: req.admin!, user: req.user! };
  const rawId = param(req, "id");
  const { stock, reason, note, write_off_reason } = req.validatedBody as z.infer<typeof UpdateProductStockSchema>;
  if (reason === "damage_write_off" && !write_off_reason) {
    res.status(400).json({ error: "write_off_reason_required" });
    return;
  }
  const storedNote = reason === "damage_write_off" && write_off_reason ? writeOffNote(write_off_reason, note) : (note ?? undefined);

  // CAT-004: Refuse product-level absolute stock edits on multi-variant products
  const { data: variants, error: varErr } = await ctx.admin
    .from("product_variants")
    .select("id, sku, on_hand")
    .eq("product_id", rawId)
    .is("archived_at", null);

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

  // #321: units in at no known cost would enter at 0; the owner sets the cost on the product page first.
  const only = variants[0] as { id: string; sku: string | null; on_hand: number | string };
  if (reason === "damage_write_off" && stock >= Number(only.on_hand ?? 0)) {
    res.status(400).json({ error: "A write-off takes stock off: the new stock must be lower" });
    return;
  }
  if (stock > Number(only.on_hand ?? 0)) {
    const { data: cost, error: costErr } = await ctx.admin
      .from("variant_costs").select("cost_is_free, opening_cost, avg_cost, cost_price").eq("variant_id", only.id).maybeSingle();
    if (costErr) {
      sendDbError(req, res, costErr);
      return;
    }
    if (!variantHasCost(cost as VariantCostRow | null)) {
      res.status(400).json({ error: "cost_required", code: "ST060", items: [{ variant_id: only.id, sku: only.sku ?? null, title: null }] });
      return;
    }
  }

  const { data: resultingStock, error: rpcErr } = await setProductStockSafe(
    ctx.admin,
    rawId,
    stock,
    ctx.user.id,
    reason,
    storedNote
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
    // #651: previous stock, the reason and the seller's note, so the owner sees "73 → 70, xarab oldu: qutu əzilib".
    details: {
      changes: { stock: [Number(only.on_hand ?? 0), finalStock] },
      reason: reason ?? "manual_adjustment",
      ...(reason === "damage_write_off" && write_off_reason ? { write_off_reason } : {}),
      ...(note?.trim() ? { note: note.trim().slice(0, 200) } : {}),
    },
  });

  res.json({ success: true, stock: finalStock });
});

