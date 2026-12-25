/**
 * #715: how staff and customers name an order. Every order has a running number per store from 1001 (`order_number`,
 * given by the database). The id stays the key and stays in links; a row read without its number (an old cached row,
 * a reply from an API not yet redeployed) falls back to the id's first 8 characters, as before.
 */
export interface OrderLike {
  id: string;
  order_number?: number | string | null;
}

/** "1001", or "C65753B7" when the row has no number. Templates that already print "#" take this. */
export function orderNo(order: OrderLike): string {
  const n = order.order_number;
  if (n !== null && n !== undefined && String(n).trim() !== "") return String(n);
  return String(order.id ?? "").slice(0, 8).toUpperCase();
}

/** "#1001", or "#C65753B7" when the row has no number. */
export function orderLabel(order: OrderLike): string {
  return `#${orderNo(order)}`;
}

/** The number a search for an order number means ("1001", "#1001"), or null. Short codes and phones stay text. */
export function parseOrderNumberSearch(raw: string): number | null {
  const m = /^#?\s*(\d{4,12})$/.exec(raw.trim());
  if (!m) return null;
  const n = Number(m[1]);
  return Number.isSafeInteger(n) && n > 1000 ? n : null;
}
