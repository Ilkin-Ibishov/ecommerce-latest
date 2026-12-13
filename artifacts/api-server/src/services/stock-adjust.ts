/**
 * Pure-ish helpers for POST /admin/stock/adjust: barcode/pack resolution and reason checks.
 * Writing the stock_movements row stays in the route (invariant allow-list pins that path).
 */
export interface BarcodeDb {
  from(table: "variant_barcodes"): {
    select(cols: string): { eq(col: string, value: string): PromiseLike<{ data: any[] | null }> };
  };
}

export interface AdjustInput {
  variant_id?: string;
  quantity_delta?: unknown;
  barcode?: unknown;
  pack_count?: unknown;
}

export type ResolveResult =
  | { ok: true; variantId: string | undefined; quantityDelta: unknown }
  | { ok: false; status: number; body: Record<string, unknown> };

/** A3 / G2: resolve variant and pack quantity from a barcode (one scan of a pack of 12 -> 12). */
export async function resolveAdjustTarget(db: BarcodeDb, input: AdjustInput): Promise<ResolveResult> {
  let variantId = input.variant_id;
  let quantityDelta = input.quantity_delta;
  if (!input.barcode) return { ok: true, variantId, quantityDelta };

  const cleanBarcode = String(input.barcode).trim();
  const { data: bRows } = await db.from("variant_barcodes").select("variant_id, pack_quantity").eq("barcode", cleanBarcode);
  if (!bRows || bRows.length === 0) return { ok: true, variantId, quantityDelta };

  if (!variantId) {
    // G2 Path 1: reject ambiguous shared barcode without operator disambiguation
    if (bRows.length > 1) {
      const candidates = bRows.map((r) => r.variant_id);
      return {
        ok: false,
        status: 400,
        body: { error: `Barcode '${cleanBarcode}' matches multiple variants (${candidates.join(", ")}). Please specify variant_id.`, candidates },
      };
    }
    variantId = bRows[0].variant_id;
  }

  // G2 Path 2: read pack_quantity from THAT variant's barcode row
  const matchedRow = bRows.find((r) => r.variant_id === variantId);
  if (!matchedRow) {
    return { ok: false, status: 400, body: { error: `Barcode '${cleanBarcode}' does not belong to variant '${variantId}'` } };
  }

  if (quantityDelta === undefined || quantityDelta === null) {
    const packQty = Number(matchedRow.pack_quantity ?? 1);
    const count = typeof input.pack_count === "number" && input.pack_count !== 0 ? input.pack_count : 1;
    quantityDelta = count * packQty;
  }
  return { ok: true, variantId, quantityDelta };
}

// The endpoint is owner-only and takes only a correction or a write-off. Every other reason has its own
// document: receipts (post_goods_receipt), returns, stocktakes (post_stocktake), online sales
// (set_order_status at courier assignment), deposit pick-ups (fulfil_reservation), the till (post_counter_sale) and
// opening balances (variant creation and import).
export const VALID_REASONS = ["manual_adjustment", "damage_write_off"];

// S4 (rules §6): a write-off names one of these reasons. There is no theft code: the loss report shows who wrote off what.
export const WRITE_OFF_REASONS = ["damaged", "lost", "expired", "sample_gift", "personal_use", "decor"] as const;
export type WriteOffReason = (typeof WRITE_OFF_REASONS)[number];

/** The stored note of a write-off: "<code>" or "<code>: <text>" (the loss report reads the code before ":"). */
export function writeOffNote(code: WriteOffReason, note: string | null | undefined): string {
  const text = (note ?? "").trim();
  return text ? `${code}: ${text}` : code;
}

export interface VariantCostRow {
  cost_is_free: boolean | null;
  opening_cost: number | string | null;
  avg_cost: number | string | null;
  cost_price: number | string | null;
}

/** #321: stock may come in only at a known cost, or with the explicit "free" tick (same test as post_stocktake). */
export function variantHasCost(row: VariantCostRow | null | undefined): boolean {
  if (!row) return false;
  if (row.cost_is_free) return true;
  if (row.opening_cost !== null && row.opening_cost !== undefined) return true;
  return Number(row.avg_cost ?? 0) > 0 || Number(row.cost_price ?? 0) > 0;
}
