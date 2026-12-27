import type { Request, Response } from "express";
import { UpdateVariantBody } from "@workspace/api-zod";
import { writeAudit } from "../lib/audit";
import { auditDiff } from "../lib/audit-diff";
import { auditRead } from "../lib/audit-label";
import { router, requireTeam, guard } from "./inventory-shared";
import { can } from "../middlewares/requireTeam";
import { param } from "../lib/param";
import { callAdminRpc, isStErrorCode, sendDbError } from "../lib/db-error";
import { detectBarcodeSource } from "../lib/barcode-lookup";
import { sendBarcodeConflictIfDuplicate } from "./admin/products-shared";
import { correctCostIfChanged } from "../lib/inventory/variant-cost";
import { replaceVariantOptionValues, validateOptionValueIds } from "../lib/inventory/variant-options";
import { zodErrorText } from "../lib/zod-error";

// Update variant. Price and the default variant need products.manage; a cost correction needs products.manage and
// money.view (#538, rbac-v1.md §4.3, §9.2). stock.manage alone edits the other fields.
router.patch("/admin/variants/:id", requireTeam, guard("PATCH /admin/variants/:id"), async (req: Request, res: Response): Promise<void> => {
  const admin = req.admin!;
  const user = req.user!;
  const canCost = can(req, "products.manage") && can(req, "money.view");
  const variantId = param(req, "id");
  const parsed = UpdateVariantBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: zodErrorText(parsed.error) });
    return;
  }
  const { sku, barcode, price, unit_of_measure, sort_order, is_default, cost_price, cost_is_free, cost_note, track_stock, low_stock_threshold, pack_quantity, pack_unit, option_value_ids } = parsed.data;

  if ((price !== undefined || is_default !== undefined || option_value_ids !== undefined) && !can(req, "products.manage")) {
    res.status(403).json({ error: "missing_permission" });
    return;
  }
  // A cost correction (S3 AC7): products.manage and money.view.
  if ((cost_price !== undefined || cost_note !== undefined || cost_is_free !== undefined) && !canCost) {
    res.status(403).json({ error: "missing_permission" });
    return;
  }
  if (cost_price === null) {
    res.status(400).json({ error: "cost_required" });
    return;
  }

  const updates: {
    sku?: string | null;
    price?: number;
    unit_of_measure?: string;
    track_stock?: boolean;
    low_stock_threshold?: number | null;
    sort_order?: number;
    is_default?: boolean;
  } = {};
  if (sku !== undefined) updates.sku = sku ? String(sku).trim() : null;
  if (price !== undefined) updates.price = price;
  if (unit_of_measure !== undefined) updates.unit_of_measure = unit_of_measure;
  if (track_stock !== undefined) updates.track_stock = !!track_stock;
  if (low_stock_threshold !== undefined) {
    updates.low_stock_threshold = typeof low_stock_threshold === "number" && low_stock_threshold >= 0 ? low_stock_threshold : null;
  }
  if (sort_order !== undefined) updates.sort_order = sort_order;
  if (is_default === false) {
    res.status(400).json({ error: "cannot_unset_default_variant" });
    return;
  }
  if (is_default === true) {
    const { data: defTarget, error: defReadErr } = await admin
      .from("product_variants")
      .select("id, archived_at")
      .eq("id", variantId)
      .maybeSingle();
    if (defReadErr) { sendDbError(req, res, defReadErr); return; }
    if (!defTarget) { res.status(404).json({ error: "Variant not found" }); return; }
    if (defTarget.archived_at) { res.status(409).json({ error: "variant_archived", code: "ST221" }); return; }
  }

  // #651: read variant before any mutation so the audit log keeps old → new and default-variant sync knows product_id/is_default.
  const before = await auditRead<Record<string, unknown>>(() => admin
    .from("product_variants").select("product_id, sku, price, unit_of_measure, track_stock, low_stock_threshold, sort_order, is_default, barcode")
    .eq("id", variantId).maybeSingle());
  const costBefore = canCost && typeof cost_price === "number"
    ? (await auditRead<{ cost_price: unknown }>(() =>
        admin.from("variant_costs").select("cost_price").eq("variant_id", variantId).maybeSingle()))?.cost_price ?? null
    : null;

  // C-2: pre-validate option_value_ids BEFORE mutating product_variants or variant_barcodes.
  let previousOptionIds: string[] = [];
  let nextOptionIds: string[] | null = null;
  if (option_value_ids !== undefined) {
    const { data: vRow, error: vErr } = await admin
      .from("product_variants")
      .select("id, product_id, variant_option_values(option_value_id)")
      .eq("id", variantId)
      .maybeSingle();
    if (vErr) { sendDbError(req, res, vErr); return; }
    if (!vRow) { res.status(404).json({ error: "Variant not found" }); return; }
    previousOptionIds = (Array.isArray(vRow.variant_option_values) ? vRow.variant_option_values : [])
      .map((vo: { option_value_id: string }) => vo.option_value_id).sort();
    const checked = await validateOptionValueIds(admin, vRow.product_id, option_value_ids, variantId);
    if (!checked.ok) {
      if (checked.status === 500) { sendDbError(req, res, checked.cause ?? new Error(checked.message)); return; }
      res.status(checked.status).json({ error: checked.message, code: checked.code });
      return;
    }
    nextOptionIds = [...checked.valueIds].sort();
  }

  // C2: pre-check barcode store uniqueness BEFORE mutating product_variants so a 409 never leaves price/sku changed.
  const trimmedBarcode = barcode !== undefined ? (barcode ? String(barcode).trim() : null) : undefined;
  if (trimmedBarcode) {
    const { data: conflict, error: conflictErr } = await admin
      .from("variant_barcodes")
      .select("variant_id")
      .eq("barcode", trimmedBarcode)
      .neq("variant_id", variantId)
      .limit(1)
      .maybeSingle();
    if (conflictErr) {
      sendDbError(req, res, conflictErr);
      return;
    }
    if (conflict) {
      res.status(409).json({
        error: "This barcode is already assigned to another product in this shop.",
        code: "variant_barcodes_store_barcode_key",
      });
      return;
    }
  }

  if (Object.keys(updates).length > 0) {
    const { data: updated, error } = await admin.from("product_variants").update(updates).eq("id", variantId).select("id");
    if (error) {
      sendDbError(req, res, error);
      return;
    }
    if (!updated || updated.length === 0) {
      res.status(404).json({ error: "Variant not found" });
      return;
    }
  } else {
    const { data: existingVariant, error: existErr } = await admin
      .from("product_variants")
      .select("id")
      .eq("id", variantId)
      .maybeSingle();
    if (existErr) {
      sendDbError(req, res, existErr);
      return;
    }
    if (!existingVariant) {
      res.status(404).json({ error: "Variant not found" });
      return;
    }
  }

  // Phase 4 (#754, H3): switch default variant right after updating product_variants (before barcodes/options)
  // so a raced ST221 never leaves barcodes or option values partially mutated.
  if (is_default === true) {
    const { error: defErr } = await callAdminRpc(admin, "set_default_variant", { p_variant_id: variantId });
    if (defErr) {
      if (isStErrorCode(defErr, "ST002")) {
        res.status(404).json({ error: "Variant not found" });
        return;
      }
      sendDbError(req, res, defErr, { logMessage: "Failed to switch default variant" });
      return;
    }
  }

  // Handle barcode update in variant_barcodes table (F3 / A3 / CAT-014)
  if (trimmedBarcode !== undefined) {
    if (trimmedBarcode) {
      const { error: demoteErr } = await admin
        .from("variant_barcodes")
        .update({ is_primary: false })
        .eq("variant_id", variantId)
        .eq("is_primary", true)
        .neq("barcode", trimmedBarcode);
      if (demoteErr) {
        sendDbError(req, res, demoteErr);
        return;
      }

      const bcRow: {
        variant_id: string;
        barcode: string;
        source: string;
        is_primary: boolean;
        pack_quantity?: number;
        pack_unit?: string;
      } = {
        variant_id: variantId,
        barcode: trimmedBarcode,
        source: detectBarcodeSource(trimmedBarcode),
        is_primary: true,
      };
      if (typeof pack_quantity === "number" && pack_quantity > 0) bcRow.pack_quantity = pack_quantity;
      if (pack_unit) bcRow.pack_unit = String(pack_unit).trim();

      const { error: bcErr } = await admin.from("variant_barcodes").upsert(
        bcRow,
        { onConflict: "variant_id,barcode" }
      );
      if (bcErr) {
        if (sendBarcodeConflictIfDuplicate(res, bcErr)) return;
        sendDbError(req, res, bcErr);
        return;
      }
      await admin.from("product_variants").update({ barcode: trimmedBarcode }).eq("id", variantId);
    } else {
      const { error: clearErr } = await admin
        .from("variant_barcodes")
        .delete()
        .eq("variant_id", variantId)
        .eq("is_primary", true);
      if (clearErr) {
        sendDbError(req, res, clearErr);
        return;
      }
      await admin.from("product_variants").update({ barcode: null }).eq("id", variantId);
    }
  }

  // Apply validated option value diff (#754, C-2).
  if (nextOptionIds !== null) {
    const replaced = await replaceVariantOptionValues(admin, variantId, nextOptionIds, previousOptionIds);
    if (replaced.error) { sendDbError(req, res, replaced.error); return; }
  }

  // C2: keep products.price / sku (and sale state) synced when editing the default variant.
  const isNowDefault = is_default === true || before?.is_default === true;
  const productId = typeof before?.product_id === "string" ? before.product_id : null;
  if (isNowDefault && productId && (updates.price !== undefined || updates.sku !== undefined)) {
    const productPatch: { price?: number; sku?: string | null; original_price?: null; is_on_sale?: false } = {};
    if (updates.price !== undefined) productPatch.price = updates.price;
    if (updates.sku !== undefined) productPatch.sku = updates.sku;
    if (updates.price !== undefined) {
      const { data: prodRow } = await admin.from("products").select("original_price, is_on_sale").eq("id", productId).maybeSingle();
      if (prodRow?.original_price != null && Number(prodRow.original_price) <= updates.price) {
        productPatch.original_price = null;
        if (prodRow.is_on_sale) productPatch.is_on_sale = false;
      }
    }
    const { error: syncErr } = await admin.from("products").update(productPatch).eq("id", productId);
    if (syncErr) { sendDbError(req, res, syncErr); return; }
  }

  // A changed cost is a correction: forward only, with a note, kept on a correction record (S3 AC7).
  if (typeof cost_price === "number") {
    const corrected = await correctCostIfChanged(admin, variantId, cost_price, cost_note, user.id, cost_price === 0 && cost_is_free === true);
    if (corrected.error) {
      sendDbError(req, res, corrected.error);
      return;
    }
  }

  const after: Record<string, unknown> = { ...updates };
  if (is_default === true) after.is_default = true;
  if (barcode !== undefined) after.barcode = barcode ? String(barcode).trim() : null;
  const changes = auditDiff(before, after);
  if (nextOptionIds !== null && JSON.stringify(previousOptionIds) !== JSON.stringify(nextOptionIds)) {
    changes.option_value_ids = [previousOptionIds, nextOptionIds];
  }
  if (canCost && typeof cost_price === "number") Object.assign(changes, auditDiff({ cost_price: costBefore }, { cost_price }));
  writeAudit({
    admin, req, actorId: user.id, action: "update_variant", entityType: "product_variant", entityId: variantId,
    details: { changes, ...(canCost && changes.cost_price && cost_note?.trim() ? { cost_note: cost_note.trim().slice(0, 200) } : {}) },
  });
  res.json({ success: true });
});
