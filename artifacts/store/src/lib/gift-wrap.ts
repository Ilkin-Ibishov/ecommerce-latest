import { formatAmount, formatAzn } from "@/lib/format-money";

/**
 * #913: a gift order's packaging choices as GET /site-settings lists them under `gift.wrap`: the active variants of
 * the product the owner picked in Settings › Hədiyyə, cheapest first. Kept apart from lib/checkout-gift so the
 * product page reads them without the checkout's code.
 */
export interface GiftWrapOption {
  variant_id: string;
  label: string;
  price: number;
}

export interface GiftWrap {
  product_id: string;
  /** The packaging product's title, for the owner's Settings screen. */
  title: string;
  options: GiftWrapOption[];
}

/** "5.00–12.00 AZN" for the product page, or one price when every choice costs the same; null with no choices. */
export function wrapPriceRange(wrap: GiftWrap | null | undefined): string | null {
  if (!wrap?.options.length) return null;
  const prices = wrap.options.map((o) => o.price);
  const low = Math.min(...prices);
  const high = Math.max(...prices);
  return low === high ? formatAzn(low) : `${formatAmount(low)}–${formatAzn(high)}`;
}
