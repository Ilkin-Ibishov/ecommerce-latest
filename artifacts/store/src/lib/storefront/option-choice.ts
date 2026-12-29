import type { TranslationKey } from "@/lib/i18n/messages";

/**
 * True when a product has more than one active variant, so quick-add cannot pick the
 * option for the customer and they must choose it on the product page.
 * `variantCount` = number of public availability rows for the product (archived variants are excluded there).
 */
export function needsOptionChoice(variantCount: number | null | undefined): boolean {
  return (variantCount ?? 0) > 1;
}

export type ProductCtaAddKey = "ProductCard.addToCart" | "StickyBar.addToCart";

/**
 * Resolves the primary CTA label for product cards and quick-view modals so both
 * stay aligned on "choose options" for multi-variant products and "out of stock" when sold out.
 */
export function resolveProductCtaLabel(
  t: (key: TranslationKey) => string,
  {
    chooseOptions,
    outOfStock = false,
    addToCartKey = "ProductCard.addToCart",
  }: {
    chooseOptions: boolean;
    outOfStock?: boolean;
    addToCartKey?: ProductCtaAddKey;
  },
): string {
  if (outOfStock) return t("StickyBar.outOfStock");
  if (chooseOptions) return t("ProductCard.chooseOptions");
  return t(addToCartKey);
}

export interface ListingSummary {
  available: number | null;
  variantCount: number;
  /** Lowest active variant price, set only when the variants' prices differ (the card then says "From X AZN"). */
  fromPrice?: number;
}

/**
 * Folds public availability rows (one per active variant) into one entry per product:
 * `available` is the sum, or null (unlimited) if any variant is null; `variantCount` is the row count.
 * `priceRows` are the active variants' prices; non-finite and non-positive prices are ignored.
 */
export function summarizeAvailability(
  rows: Array<{ product_id: string; available_quantity: number | null }>,
  priceRows: Array<{ product_id: string; price: number | string | null }> = [],
): Map<string, ListingSummary> {
  const summary = new Map<string, ListingSummary>();
  for (const row of rows) {
    const cur = summary.get(row.product_id);
    const available =
      row.available_quantity === null || cur?.available === null
        ? null
        : (cur?.available ?? 0) + Number(row.available_quantity);
    summary.set(row.product_id, { available, variantCount: (cur?.variantCount ?? 0) + 1 });
  }
  const ranges = new Map<string, { min: number; max: number }>();
  for (const row of priceRows) {
    const price = Number(row.price);
    if (!Number.isFinite(price) || price <= 0) continue;
    const cur = ranges.get(row.product_id);
    ranges.set(row.product_id, { min: Math.min(price, cur?.min ?? price), max: Math.max(price, cur?.max ?? price) });
  }
  for (const [id, { min, max }] of ranges) {
    const entry = summary.get(id);
    if (entry && min !== max) entry.fromPrice = min;
  }
  return summary;
}
