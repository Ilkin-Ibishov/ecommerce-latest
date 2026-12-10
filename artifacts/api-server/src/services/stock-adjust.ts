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

// Sales are not accepted here: online sales go through decrement_order_stock, deposit pick-ups
// through fulfil_reservation, and the till (M3) through its own priced document.
export const VALID_REASONS = [
  "goods_receipt", "customer_return",
  "return_to_supplier", "damage_write_off", "stocktake_correction",
  "manual_adjustment", "opening_balance",
];
// F5: reserved for the admin role only
export const ADMIN_ONLY_REASONS = ["opening_balance", "stocktake_correction"];
