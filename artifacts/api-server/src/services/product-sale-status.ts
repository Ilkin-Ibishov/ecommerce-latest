/**
 * §2 (docs/rules/02-catalog-and-prices.md), #658, #772: where a product may be sold by its status. Active sells
 * everywhere, hidden at the till and in phone orders but not online, archived nowhere. The database checks the same
 * (ST215 archived, ST216 hidden online). Returns the refusal's error code, or null when the sale may go ahead.
 */
export type SaleChannel = "online" | "manual";

export function productSaleRefusal(status: string | null | undefined, channel: SaleChannel): string | null {
  const s = status ?? "active";
  if (channel === "online") return s === "active" ? null : "product_not_for_sale";
  return s === "archived" ? "product_archived" : null;
}
