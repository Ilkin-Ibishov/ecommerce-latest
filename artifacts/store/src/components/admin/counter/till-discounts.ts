import type { PricedSale } from "@workspace/counter-pricing";
import type { CartLine } from "./types";

// What the till tells the seller about discounts before the sale is sent (TILL-1, rules §5). The amounts come from the
// shared pricing module; this only adds them up in whole qəpik, so the panel, the confirm window and the limit agree.

const toQ = (azn: number) => Math.round(azn * 100);

/** AZN off the products by their own discounts; the sale discount and a changed unit price are not in it. */
export const lineDiscountTotal = (priced: Pick<PricedSale, "lines">): number =>
  priced.lines.reduce((sum, l) => sum + toQ(l.line_discount), 0) / 100;

/**
 * The most this seller may take off the sale, when the sale passes it; null when it does not. The same sum as the
 * database's 'discount_limit' (post_counter_sale): prices below the list, line discounts and the sale discount together,
 * against a percent of the list total. The database still decides; this only says it before payment.
 */
export function discountLimitPassed(
  lines: Pick<CartLine, "quantity" | "unit_price" | "list_price">[],
  priced: Pick<PricedSale, "lines" | "owner_discount">,
  limitPct: number | null,
): number | null {
  if (limitPct === null) return null;
  const listQ = lines.reduce((sum, l) => sum + toQ(l.list_price) * l.quantity, 0);
  const priceCutsQ = lines.reduce((sum, l) => sum + Math.max(0, toQ(l.list_price) - toQ(l.unit_price)) * l.quantity, 0);
  const cutsQ = priceCutsQ + toQ(lineDiscountTotal(priced)) + toQ(priced.owner_discount);
  const maxQ = Math.round((listQ * toQ(limitPct)) / 10000);
  return cutsQ > maxQ ? maxQ / 100 : null;
}
