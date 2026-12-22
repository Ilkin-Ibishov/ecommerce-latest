// What a goods receipt adds up to, and what should be seen before it is confirmed. Pure: no React, no requests.
interface ReviewLine {
  quantity: number;
  unit_of_measure?: string | null;
  unit_cost?: number | null;
  total_cost?: number | null;
}

const cents = (n: number) => Math.round(Number((n * 100).toPrecision(15)));
const isAmount = (n: unknown): n is number => typeof n === "number" && Number.isFinite(n);

/** Selling at a loss can be deliberate, so this is only ever a warning. A sale price of 0 says nothing about the cost. */
export function isAboveSalePrice(cost: number | null | undefined, salePrice: number | null | undefined): boolean {
  return isAmount(cost) && isAmount(salePrice) && salePrice > 0 && cents(cost) > cents(salePrice);
}

export interface ReceiptTotals {
  lines: number;
  quantity: number;
  /** The unit all lines share ("pcs" when none is stored); null when they differ. */
  unit: string | null;
  goods: number;
  extra: number;
  total: number;
}

export function receiptTotals(lines: ReviewLine[], additionalCosts?: number | null): ReceiptTotals {
  const units = new Set(lines.map((l) => l.unit_of_measure || "pcs"));
  const goods = lines.reduce(
    (sum, l) => sum + (isAmount(l.total_cost) ? l.total_cost : isAmount(l.unit_cost) ? l.quantity * l.unit_cost : 0), 0);
  const extra = isAmount(additionalCosts) && additionalCosts > 0 ? additionalCosts : 0;
  return {
    lines: lines.length,
    // Quantities have at most 3 decimals; the sum of floats must not show more.
    quantity: Math.round(lines.reduce((sum, l) => sum + l.quantity, 0) * 1000) / 1000,
    unit: units.size === 1 ? [...units][0]! : null,
    goods,
    extra,
    total: goods + extra,
  };
}

/** Nothing the entry bar still holds goes with the receipt. */
export interface Unfinished {
  /** Text left in the search box. */
  text: string;
  /** Lines that did not reach the receipt. */
  failed: number;
}
