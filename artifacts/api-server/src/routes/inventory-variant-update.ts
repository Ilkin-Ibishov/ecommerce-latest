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
import { validateOptionValueIds } from "../lib/inventory/variant-options";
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

  // #785: every write below happens in one transaction (admin_update_variant), so a failure leaves nothing half-edited.
  // products.price/sku follow the default variant and product_variants.barcode follows variant_barcodes in the database.
  const patch: Record<string, unknown> = { ...updates };
  if (is_default === true) patch.is_default = true;
  if (trimmedBarcode !== undefined) {
    patch.barcode = trimmedBarcode;
    if (trimmedBarcode) patch.barcode_source = detectBarcodeSource(trimmedBarcode);
    if (typeof pack_quantity === "number" && pack_quantity > 0) patch.pack_quantity = pack_quantity;
    if (pack_unit) patch.pack_unit = String(pack_unit).trim();
  }
  if (nextOptionIds !== null) patch.option_value_ids = nextOptionIds;
  if (typeof cost_price === "number") Object.assign(patch, { cost_price, cost_is_free: cost_is_free === true, cost_note: cost_note ?? null });
  const { error: rpcErr } = await callAdminRpc(admin, "admin_update_variant", { p_variant_id: variantId, p_actor_id: user.id, p_patch: patch });
  if (rpcErr) {
    if (isStErrorCode(rpcErr, "ST002")) { res.status(404).json({ error: "Variant not found" }); return; }
    if (sendBarcodeConflictIfDuplicate(res, rpcErr)) return;
    sendDbError(req, res, rpcErr);
    return;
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
