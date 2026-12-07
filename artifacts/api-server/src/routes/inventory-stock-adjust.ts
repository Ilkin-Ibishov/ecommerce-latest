import type { Request, Response } from "express";
import { writeAudit } from "../lib/audit";
import { router, requireStaffOrAdmin } from "./inventory-shared";
import { sendDbError } from "../lib/db-error";

// ─── 4. Stock Adjustment via Movement Ledger ──────────────────
router.post("/admin/stock/adjust", requireStaffOrAdmin, async (req: Request, res: Response) => {
  const admin = req.admin!;
  const user = req.user!;
  const userRole = req.userRole;
  let { variant_id, quantity_delta, reason, note, unit_cost, barcode, pack_count, posting_date, transaction_id, correlation_id } = req.body;

  // A3 / G2: Resolve barcode and pack quantity if barcode is provided (e.g. 1 scan of pack 12 -> 12)
  if (barcode) {
    const cleanBarcode = String(barcode).trim();
    const { data: bRows } = await (admin as any)
      .from("variant_barcodes")
      .select("variant_id, pack_quantity")
      .eq("barcode", cleanBarcode);

    if (bRows && bRows.length > 0) {
      if (!variant_id) {
        // G2 Path 1: reject ambiguous shared barcode without operator disambiguation
        if (bRows.length > 1) {
          const candidates = bRows.map((r: any) => r.variant_id);
          return res.status(400).json({
            error: `Barcode '${cleanBarcode}' matches multiple variants (${candidates.join(", ")}). Please specify variant_id.`,
            candidates,
          });
        }
        variant_id = bRows[0].variant_id;
      }

      // G2 Path 2: read pack_quantity from THAT variant's barcode row
      const matchedRow = bRows.find((r: any) => r.variant_id === variant_id);
      if (!matchedRow) {
        return res.status(400).json({
          error: `Barcode '${cleanBarcode}' does not belong to variant '${variant_id}'`,
        });
      }

      const packQty = Number(matchedRow.pack_quantity ?? 1);
      if (quantity_delta === undefined || quantity_delta === null) {
        const count = typeof pack_count === "number" && pack_count !== 0 ? pack_count : 1;
        quantity_delta = count * packQty;
      }
    }
  }

  if (!variant_id || typeof quantity_delta !== "number" || quantity_delta === 0) {
    return res.status(400).json({ error: "variant_id (or valid barcode) and non-zero numeric quantity_delta are required" });
  }

  const VALID_REASONS = [
    // Sales are not accepted here: online sales go through decrement_order_stock,
    // deposit pick-ups through fulfil_reservation, and the till (M3) through its own
    // priced document. A bare adjustment would record a sale with no price.
    "goods_receipt", "customer_return",
    "return_to_supplier", "damage_write_off", "stocktake_correction",
    "manual_adjustment", "opening_balance",
  ];
  if (!VALID_REASONS.includes(reason)) {
    return res.status(400).json({ error: `Invalid reason. Allowed: ${VALID_REASONS.join(", ")}` });
  }

  // F5: Restrict opening_balance and stocktake_correction to admin role only
  const ADMIN_ONLY_REASONS = ["opening_balance", "stocktake_correction"];
  if (ADMIN_ONLY_REASONS.includes(reason) && userRole !== "admin") {
    return res.status(403).json({
      error: `Reason '${reason}' is reserved for administrator role only`,
    });
  }

  // A1, A2: Set posting_date, transaction_id, correlation_id on movement row
  const movementRow: Record<string, unknown> = {
    variant_id,
    quantity_delta,
    reason,
    reference_type: "manual",
    actor_id: user.id,
    note: note || null,
      };
  if (posting_date) movementRow.posting_date = posting_date;
  if (transaction_id) movementRow.transaction_id = transaction_id;
  if (correlation_id) movementRow.correlation_id = correlation_id;

  const { error } = await (admin as any).from("stock_movements").insert(movementRow);

  if (error) {
    if ((error as any).code === "ST001") {
      return res.status(409).json({ error: "Insufficient stock" });
    }
    return sendDbError(req, res, error);
  }

  const { data: updatedVariant } = await (admin as any)
    .from("product_variants")
    .select("id, on_hand")
    .eq("id", variant_id)
    .single();

  writeAudit({ admin, req, actorId: user.id, action: "adjust_stock_movement", entityType: "product_variant", entityId: String(variant_id), details: req.body });
  return res.json({ success: true, on_hand: Number(updatedVariant?.on_hand ?? 0) });
});
