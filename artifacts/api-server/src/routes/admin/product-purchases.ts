import type { Request, Response } from "express";
import { requireTeam, guard, can } from "../../middlewares/requireTeam";
import { sendDbError } from "../../lib/db-error";
import { isUuid, param } from "../../lib/param";
import type { StoreDb } from "../../lib/store-db";
import { router } from "./receipts-shared";
import { PURCHASE_HISTORY_LIMIT, openingCostRange, shapePurchaseReceipt, type RawProductPurchaseRow } from "./product-purchases-shape";

// ─── Product page "Alış" panel (#939) ─────────────────────────────────────────
// The newest posted goods receipts that hold any variant of the product. Drafts and reversed receipts are left out:
// a draft has not arrived, a reversed receipt never counted (its copy is a receipt of its own). Costs need
// money.view, as on GET /admin/receipts/:id.
router.get("/admin/products/:id/purchases", requireTeam, guard("GET /admin/products/:id/purchases"), async (req: Request, res: Response): Promise<void> => {
  const productId = param(req, "id");
  if (!isUuid(productId)) {
    res.status(400).json({ error: "invalid_id" });
    return;
  }
  const admin = req.admin!;
  const seesCost = can(req, "money.view");

  const { data, count, error } = await admin
    .from("goods_receipts")
    .select(
      `
      id, receipt_number, reference_note, posted_at, posting_date,
      suppliers (id, name),
      goods_receipt_lines!inner (
        id, variant_id, quantity, sort_order,
        ${seesCost ? "goods_receipt_line_costs (unit_cost)," : ""}
        product_variants!inner (
          id, sku, unit_of_measure, product_id,
          variant_option_values (product_option_values (value, product_option_types (id, sort_order)))
        )
      )
    `,
      { count: "exact" },
    )
    .eq("status", "posted")
    .eq("goods_receipt_lines.product_variants.product_id", productId)
    // Newest first as last_purchase_costs (COALESCE(posted_at, posting_date)): posting always sets posted_at, so the
    // posting date only orders receipts posted before that column was filled.
    .order("posted_at", { ascending: false, nullsFirst: false })
    .order("posting_date", { ascending: false })
    .order("id", { ascending: false })
    .limit(PURCHASE_HISTORY_LIMIT);
  if (error) {
    sendDbError(req, res, error);
    return;
  }
  const rows = (data ?? []) as unknown as RawProductPurchaseRow[];
  const total = count ?? rows.length;

  if (!seesCost) {
    res.json({ items: rows.map((r) => shapePurchaseReceipt(r)), total });
    return;
  }

  const newest = rows[0];
  const newestVariants = [...new Set((newest?.goods_receipt_lines ?? []).map((l) => l.variant_id))];
  const none = Promise.resolve({ data: null, error: null });
  const [landedReads, correction, opening] = await Promise.all([
    Promise.all(rows.map((r) => admin.rpc("receipt_landed_costs", { p_receipt_id: r.id }))),
    newest && newestVariants.length > 0
      ? admin.from("variant_cost_corrections").select("created_at")
        .in("variant_id", newestVariants).gt("created_at", newest.posted_at ?? newest.posting_date)
        .order("created_at", { ascending: false }).limit(1).maybeSingle()
      : none,
    total === 0 ? openingCosts(admin, productId) : none,
  ]);
  const failed = landedReads.find((r) => r.error)?.error ?? correction.error ?? opening.error;
  if (failed) {
    sendDbError(req, res, failed);
    return;
  }

  const items = rows.map((r, i) => {
    const landed = new Map<string, number>();
    (landedReads[i]?.data as Array<{ line_id: string; landed_unit_cost: number | string }> | null)?.forEach((c) =>
      landed.set(c.line_id, Number(c.landed_unit_cost)));
    const shaped = shapePurchaseReceipt(r, landed);
    const correctedAt = (correction.data as { created_at: string } | null)?.created_at ?? null;
    return i === 0 ? { ...shaped, cost_corrected_at: correctedAt } : shaped;
  });
  const range = openingCostRange((opening.data as Array<{ opening_cost: number | string | null }> | null) ?? []);
  res.json({ items, total, opening_cost_min: range.min, opening_cost_max: range.max });
});

/** The opening costs of every variant of the product, asked only when it has no posted receipt. */
async function openingCosts(admin: StoreDb, productId: string) {
  const { data: variants, error } = await admin.from("product_variants").select("id").eq("product_id", productId).limit(500);
  if (error) return { data: null, error };
  const ids = (variants ?? []).map((v: { id: string }) => v.id);
  if (ids.length === 0) return { data: [], error: null };
  return admin.from("variant_costs").select("opening_cost").in("variant_id", ids);
}
