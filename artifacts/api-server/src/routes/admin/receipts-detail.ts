import type { Request, Response } from "express";
import { requireTeam, guard, can } from "../../middlewares/requireTeam";
import { sendDbError } from "../../lib/db-error";
import { router, RawReceiptDetailRow, lineCost, optionValues, paramId, pickProductTitle, reversalReason } from "./receipts-shared";

// ─── 3. Get Receipt Detail with Lines ─────────────────────────────────────────
router.get("/admin/receipts/:id", requireTeam, guard("GET /admin/receipts/:id"), async (req: Request, res: Response): Promise<void> => {
  const admin = req.admin!;
  const seesCost = can(req, "money.view"); // #538 §9.2: costs need money.view
  const id = paramId(req.params.id);

  const { data: rawReceipt, error } = await admin
    .from("goods_receipts")
    .select(`
      id, receipt_number, supplier_id, posting_date, reference_note, note, status, transaction_id, created_at, updated_at, posted_at, copied_from_id,
      suppliers (id, name),
      posted_by_user:users!goods_receipts_posted_by_fkey (full_name),
      goods_receipt_lines (
        id, receipt_id, variant_id, quantity, sort_order, created_at,
        ${seesCost ? "goods_receipt_line_costs (unit_cost)," : ""}
        product_variants (
          id, sku, price, unit_of_measure,
          products (id, product_translations (lang_code, title)),
          variant_option_values (product_option_values (value, product_option_types (id, sort_order)))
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

  const isDraft = receipt.status === "draft";
  const isReversed = receipt.status === "reversed";
  const none = Promise.resolve({ data: null, error: null });
  let addlCosts = 0;
  const lastCosts = new Map<string, { cost: number; at: string }>();
  const landedCosts = new Map<string, number>();

  if (seesCost) {
    const rows = receipt.goods_receipt_lines ?? [];
    const [ac, last, landed] = await Promise.all([
      admin.from("goods_receipt_costs").select("additional_costs").eq("receipt_id", id).maybeSingle(),
      isDraft && rows.length > 0
        ? admin.rpc("last_purchase_costs", { p_variant_ids: [...new Set(rows.map((l) => l.variant_id))] })
        : none,
      isDraft ? none : admin.rpc("receipt_landed_costs", { p_receipt_id: id }),
    ]);
    const failed = ac.error ?? last.error ?? landed.error;
    if (failed) {
      sendDbError(req, res, failed);
      return;
    }
    if (ac.data?.additional_costs != null) addlCosts = Number(ac.data.additional_costs);
    last.data?.forEach((c) => lastCosts.set(c.variant_id, { cost: Number(c.unit_cost), at: c.posted_at }));
    landed.data?.forEach((c) => landedCosts.set(c.line_id, Number(c.landed_unit_cost)));
  }

  // A reversed receipt says why, and links to the draft made from it; that draft links back.
  const linked = "id, receipt_number";
  const [reversal, copy, copiedFrom] = await Promise.all([
    isReversed && receipt.transaction_id
      ? admin.from("stock_movements").select("note, created_at, users (full_name)").eq("correlation_id", receipt.transaction_id)
        .eq("reference_type", "goods_receipt_line").eq("reason", "return_to_supplier").order("id").limit(1).maybeSingle()
      : none,
    isReversed ? admin.from("goods_receipts").select(linked).eq("copied_from_id", id).maybeSingle() : none,
    receipt.copied_from_id ? admin.from("goods_receipts").select(linked).eq("id", receipt.copied_from_id).maybeSingle() : none,
  ]);
  const linkError = reversal.error ?? copy.error ?? copiedFrom.error;
  if (linkError) {
    sendDbError(req, res, linkError);
    return;
  }
  const reversedBy = reversal.data as unknown as { note: string | null; created_at: string; users: { full_name: string | null } | null } | null;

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

      const unitCost = seesCost ? lineCost(l) : null;
      const lineTotalCost = unitCost != null ? Number((qty * unitCost).toFixed(2)) : null;
      if (lineTotalCost != null) totalCostSum += lineTotalCost;

      return {
        id: l.id,
        receipt_id: l.receipt_id,
        variant_id: l.variant_id,
        sku: pv?.sku ?? null,
        unit_of_measure: pv?.unit_of_measure ?? "pcs",
        product_title: title,
        options: optionValues(l),
        quantity: qty,
        sort_order: l.sort_order,
        ...(pv ? { sale_price: Number(pv.price) } : {}),
        ...(seesCost ? { unit_cost: unitCost, total_cost: lineTotalCost } : {}),
        ...(seesCost && isDraft
          ? { last_unit_cost: lastCosts.get(l.variant_id)?.cost ?? null, last_cost_at: lastCosts.get(l.variant_id)?.at ?? null }
          : {}),
        ...(seesCost && !isDraft ? { landed_unit_cost: landedCosts.get(l.id) ?? null } : {}),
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
    ...(isDraft ? {} : { posted_at: receipt.posted_at, posted_by_name: receipt.posted_by_user?.full_name ?? null }),
    ...(isReversed
      ? {
          reversal_reason: reversalReason(reversedBy?.note, receipt.receipt_number),
          reversed_at: reversedBy?.created_at ?? null,
          reversed_by_name: reversedBy?.users?.full_name ?? null,
          copy: copy.data,
        }
      : {}),
    copied_from: copiedFrom.data,
    total_quantity: totalQty,
    ...(seesCost
      ? { total_cost: Number((totalCostSum + addlCosts).toFixed(2)), additional_costs: addlCosts }
      : {}),
    lines,
    created_at: receipt.created_at,
    updated_at: receipt.updated_at,
  });
});
