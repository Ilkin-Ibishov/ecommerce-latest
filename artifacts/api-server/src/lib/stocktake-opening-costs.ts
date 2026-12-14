import { variantHasCost, type VariantCostRow } from "./variant-cost";
import type { StockItem } from "./stock-item-errors";

/** One opening cost the owner typed on an opening count (POST /admin/stocktakes/:id/opening-costs). */
export interface OpeningCostInput {
  variant_id: string;
  opening_unit_cost: number;
  cost_is_free?: boolean;
}

export interface OpeningCostRefusal {
  status: 400 | 409;
  body: { error: string; code: string; items: StockItem[] };
}

/** What the check reads: the items' cost rows and their SKU and title. */
export interface OpeningCostLookup {
  costs: Array<VariantCostRow & { variant_id: string }>;
  items: Map<string, { sku: string | null; title: string | null }>;
}

/**
 * S4 audit findings 1 and 4 (rules §2: the opening cost is required, entered by the owner, 0 only with the "pulsuz"
 * tick; set_opening_cost: set once, a later change is a correction). Same rules as post_stocktake's
 * stocktake_apply_costs, told to the owner when the costs are saved rather than at posting:
 * - an item that already has a cost takes no opening cost here (409 cost_immutable, ST062): its cost is corrected on
 *   the product, with a note and a record;
 * - an opening cost of 0 needs the free tick (400 cost_free_tick_required, ST061).
 */
export function refuseOpeningCosts(costs: ReadonlyArray<OpeningCostInput>, lookup: OpeningCostLookup): OpeningCostRefusal | null {
  const known = new Map(lookup.costs.map((c) => [c.variant_id, c]));
  const item = (id: string): StockItem => ({
    variant_id: id,
    sku: lookup.items.get(id)?.sku ?? null,
    title: lookup.items.get(id)?.title ?? null,
  });
  const withCost = costs.filter((c) => variantHasCost(known.get(c.variant_id)));
  if (withCost.length > 0) {
    return { status: 409, body: { error: "cost_immutable", code: "ST062", items: withCost.map((c) => item(c.variant_id)) } };
  }
  const zeroNoTick = costs.filter((c) => c.opening_unit_cost === 0 && c.cost_is_free !== true);
  if (zeroNoTick.length > 0) {
    return {
      status: 400,
      body: { error: "cost_free_tick_required", code: "ST061", items: zeroNoTick.map((c) => item(c.variant_id)) },
    };
  }
  return null;
}
