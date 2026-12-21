import type { OnHandChange } from "@/lib/queries/order-hold-queue";
import type { StockErrorItem } from "@/lib/stock-items-error";
import type { StocktakeVarianceResponse } from "./types";

/**
 * #441: the on-hand drops a draft stocktake would post: each counted line below the system quantity, and on a full
 * count each uncounted item set to 0. Used to name the open orders the posting leaves without stock.
 */
export function stocktakeStockChanges(
  data: StocktakeVarianceResponse | null,
  uncountedItems: StockErrorItem[],
): OnHandChange[] {
  if (!data || data.stocktake.status !== "draft") return [];
  const changes: OnHandChange[] = data.items
    .filter((it) => it.variance_quantity < 0)
    .map((it) => ({ variant_id: it.variant_id, delta: it.variance_quantity }));
  if (data.stocktake.is_full) {
    for (const item of uncountedItems) {
      const onHand = Number(item.on_hand ?? 0);
      if (onHand > 0) changes.push({ variant_id: item.variant_id, delta: -onHand });
    }
  }
  return changes;
}
