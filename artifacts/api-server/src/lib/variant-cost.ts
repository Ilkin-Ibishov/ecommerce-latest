export interface VariantCostRow {
  cost_is_free: boolean | null;
  opening_cost: number | string | null;
  avg_cost: number | string | null;
  cost_price: number | string | null;
}

/**
 * #321: stock may come in only at a known cost, or with the explicit "free" tick. Same test as post_stocktake's
 * (stocktake_apply_costs): an opening cost, average or cost above 0, or the tick. An opening cost of 0 without the
 * tick is no cost (S4 audit finding 1).
 */
export function variantHasCost(row: VariantCostRow | null | undefined): boolean {
  if (!row) return false;
  if (row.cost_is_free) return true;
  return Number(row.opening_cost ?? 0) > 0 || Number(row.avg_cost ?? 0) > 0 || Number(row.cost_price ?? 0) > 0;
}
