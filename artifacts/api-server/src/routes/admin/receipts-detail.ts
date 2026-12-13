import type { Request, Response } from "express";
import { requireStaffOrAdmin } from "../../middlewares/requireStaffOrAdmin";
import { sendDbError } from "../../lib/db-error";
import { router, RawReceiptDetailRow, paramId, pickProductTitle } from "./receipts-shared";

// ─── 3. Get Receipt Detail with Lines ─────────────────────────────────────────
router.get("/admin/receipts/:id", requireStaffOrAdmin, async (req: Request, res: Response): Promise<void> => {
  const admin = req.admin!;
  const userRole = req.userRole!;
  const id = paramId(req.params.id);

  const { data: rawReceipt, error } = await admin
    .from("goods_receipts")
    .select(`
      id, receipt_number, supplier_id, posting_date, reference_note, note, status, transaction_id, created_at, updated_at,
      suppliers (id, name),
      goods_receipt_lines (
        id, receipt_id, variant_id, quantity, sort_order, created_at,
        product_variants (
          id, sku, price, unit_of_measure,
          products (id, product_translations (lang_code, title))
        )
      )
    `)
    .eq("id", id)
    .maybeSingle();

  if (error) {
    sendDbError(req, res, error);
    return;
  }
  const receipt = rawReceipt as unknown as RawReceiptDetailRow | null;
  if (!receipt) {
    res.status(404).json({ error: "Goods receipt not found" });
    return;
  }

  let addlCosts = 0;
  const lineCostsMap = new Map<string, number>();
  const linesWithCost = new Set<string>();

  if (userRole === "admin") {
    const { data: ac, error: acErr } = await admin
      .from("goods_receipt_costs")
      .select("additional_costs")
      .eq("receipt_id", id)
      .maybeSingle();
    if (acErr) {
      sendDbError(req, res, acErr);
      return;
    }
    if (ac?.additional_costs != null) addlCosts = Number(ac.additional_costs);

    const lineIds = (receipt.goods_receipt_lines ?? []).map((l) => l.id);
    if (lineIds.length > 0) {
      const { data: lcs, error: lcErr } = await admin
        .from("goods_receipt_line_costs")
        .select("line_id, unit_cost")
        .in("line_id", lineIds);
      if (lcErr) {
        sendDbError(req, res, lcErr);
        return;
      }
      (lcs ?? []).forEach((lc) => lineCostsMap.set(lc.line_id, Number(lc.unit_cost)));
    }
  } else {
    // A seller types the invoice cost but never reads it back (S3): only whether a line has one.
    const lineIds = (receipt.goods_receipt_lines ?? []).map((l) => l.id);
    if (lineIds.length > 0) {
      const { data: lcs, error: lcErr } = await admin
        .from("goods_receipt_line_costs")
        .select("line_id")
        .in("line_id", lineIds)
        .not("unit_cost", "is", null);
      if (lcErr) {
        sendDbError(req, res, lcErr);
        return;
      }
      (lcs ?? []).forEach((lc) => linesWithCost.add(lc.line_id));
    }
  }

  let totalQty = 0;
  let totalCostSum = 0;

  const lines = (receipt.goods_receipt_lines ?? [])
    .slice()
    .sort((a, b) => a.sort_order - b.sort_order)
    .map((l) => {
      const pv = l.product_variants;
      const prod = pv?.products;
      const title = pickProductTitle(prod?.product_translations, pv?.sku);
      const qty = Number(l.quantity);
      totalQty += qty;

      const unitCost = userRole === "admin" ? (lineCostsMap.get(l.id) ?? null) : null;
      const lineTotalCost = unitCost != null ? Number((qty * unitCost).toFixed(2)) : null;
      if (lineTotalCost != null) totalCostSum += lineTotalCost;

      return {
        id: l.id,
        receipt_id: l.receipt_id,
        variant_id: l.variant_id,
        sku: pv?.sku ?? null,
        unit_of_measure: pv?.unit_of_measure ?? "pcs",
        product_title: title,
        quantity: qty,
        sort_order: l.sort_order,
        ...(userRole === "admin"
          ? { unit_cost: unitCost, total_cost: lineTotalCost, has_cost: unitCost != null }
          : { has_cost: linesWithCost.has(l.id) }),
        created_at: l.created_at,
      };
    });

  res.json({
    id: receipt.id,
    receipt_number: receipt.receipt_number,
    supplier_id: receipt.suppliers?.id ?? receipt.supplier_id ?? null,
    supplier_name: receipt.suppliers?.name ?? null,
    posting_date: receipt.posting_date,
    reference_note: receipt.reference_note,
    note: receipt.note,
    status: receipt.status,
    transaction_id: receipt.transaction_id,
    total_quantity: totalQty,
    ...(userRole === "admin"
      ? { total_cost: Number((totalCostSum + addlCosts).toFixed(2)), additional_costs: addlCosts }
      : {}),
    lines,
    created_at: receipt.created_at,
    updated_at: receipt.updated_at,
  });
});
