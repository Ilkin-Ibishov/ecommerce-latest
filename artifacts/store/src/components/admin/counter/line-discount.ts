import { lineDiscountQ, type LineDiscount } from "@workspace/counter-pricing";

// A cart line's own discount (rules §5): a percent of the whole line, or AZN off the whole line, before the sale
// discount. The amount itself comes from the shared pricing module; these are the till's checks around it.

type PricedPart = { quantity: number; unit_price: number };

const grossQ = (l: PricedPart) => Math.round(l.unit_price * 100) * l.quantity;

/** Unit price × quantity in AZN: the most an AZN discount on the line may be. */
export const lineGross = (l: PricedPart): number => grossQ(l) / 100;

/** What the line comes to after its own discount and before the sale discount, as the printed receipt shows it. */
export const lineNet = (l: PricedPart & { discount?: LineDiscount | null }): number =>
  (grossQ(l) - lineDiscountQ(grossQ(l), l.discount)) / 100;

/** A typed discount: above 0, at most two decimals, up to 100 for a percent and up to the line for AZN. */
export function parseLineDiscount(text: string, type: LineDiscount["type"], gross: number): number | null {
  const cleaned = text.trim().replace(",", ".");
  if (!/^\d+(\.\d{1,2})?$/.test(cleaned)) return null;
  const n = Number(cleaned);
  return n > 0 && n <= (type === "percent" ? 100 : gross) ? n : null;
}

/** An AZN discount left larger than its line after the quantity or the price went down. The seller fixes it. */
export const lineDiscountTooLarge = (l: PricedPart & { discount?: LineDiscount | null }): boolean =>
  l.discount?.type === "amount" && Math.round(l.discount.value * 100) > grossQ(l);

/** A line given away: 0.00 after its own discount. One that waits for a smaller discount is not counted. */
export const isZeroLine = (l: PricedPart & { discount?: LineDiscount | null }): boolean =>
  !lineDiscountTooLarge(l) && grossQ(l) - lineDiscountQ(grossQ(l), l.discount) <= 0;

/** "10%" and "7.5%", never "10.00%". */
export const formatPercent = (value: number | string): string => `${Number(value)}%`;
