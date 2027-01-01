import { lineCost, optionValues, type RawReceiptDetailLine } from "./receipts-shared";

// #939: the "Alış" panel on a product's page. Pure shaping of what GET /admin/products/:id/purchases reads, so the
// route stays a list of reads and this stays testable without a database.

/** The product page lists this many receipts; older ones are only counted. */
export const PURCHASE_HISTORY_LIMIT = 5;

export interface RawProductPurchaseRow {
  id: string;
  receipt_number: string;
  reference_note: string | null;
  posted_at: string | null;
  posting_date: string;
  suppliers?: { id: string; name: string } | null;
  /** Only this product's lines: the read filters them with an inner embed. */
  goods_receipt_lines?: RawReceiptDetailLine[] | null;
}

export interface ProductPurchaseLine {
  variant_id: string;
  sku: string | null;
  unit_of_measure: string;
  options: string[];
  quantity: number;
  unit_cost?: number | null;
  landed_unit_cost?: number | null;
}

export interface ProductPurchaseReceipt {
  receipt_id: string;
  receipt_number: string;
  reference_note: string | null;
  received_at: string;
  supplier_id: string | null;
  supplier_name: string | null;
  lines: ProductPurchaseLine[];
  cost_corrected_at?: string | null;
}

/**
 * One receipt as the panel shows it. Cost keys are added only when `landed` is given (money.view), so a caller
 * without money.view never receives a cost key at all, not even a null one.
 */
export function shapePurchaseReceipt(row: RawProductPurchaseRow, landed?: ReadonlyMap<string, number>): ProductPurchaseReceipt {
  const lines = (row.goods_receipt_lines ?? [])
    .slice()
    .sort((a, b) => a.sort_order - b.sort_order)
    .map((l): ProductPurchaseLine => ({
      variant_id: l.variant_id,
      sku: l.product_variants?.sku ?? null,
      unit_of_measure: l.product_variants?.unit_of_measure ?? "pcs",
      options: optionValues(l),
      quantity: Number(l.quantity),
      ...(landed ? { unit_cost: lineCost(l), landed_unit_cost: landed.get(l.id) ?? null } : {}),
    }));
  return {
    receipt_id: row.id,
    receipt_number: row.receipt_number,
    reference_note: row.reference_note,
    // Same order as last_purchase_costs: the time it was confirmed, else its posting date.
    received_at: row.posted_at ?? row.posting_date,
    supplier_id: row.suppliers?.id ?? null,
    supplier_name: row.suppliers?.name ?? null,
    lines,
  };
}

/** Lowest and highest opening cost of the product's variants; nulls when none has one. */
export function openingCostRange(rows: ReadonlyArray<{ opening_cost: number | string | null }>): { min: number | null; max: number | null } {
  const costs = rows.flatMap((r) => (r.opening_cost == null ? [] : [Number(r.opening_cost)]));
  if (costs.length === 0) return { min: null, max: null };
  return { min: Math.min(...costs), max: Math.max(...costs) };
}
