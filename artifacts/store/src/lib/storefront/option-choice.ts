/**
 * True when a product has more than one active variant, so quick-add cannot pick the
 * option for the customer and they must choose it on the product page.
 * `variantCount` = number of public availability rows for the product (archived variants are excluded there).
 */
export function needsOptionChoice(variantCount: number | null | undefined): boolean {
  return (variantCount ?? 0) > 1;
}

/**
 * Folds public availability rows (one per active variant) into one entry per product:
 * `available` is the sum, or null (unlimited) if any variant is null; `variantCount` is the row count.
 */
export function summarizeAvailability(
  rows: Array<{ product_id: string; available_quantity: number | null }>,
): Map<string, { available: number | null; variantCount: number }> {
  const summary = new Map<string, { available: number | null; variantCount: number }>();
  for (const row of rows) {
    const cur = summary.get(row.product_id);
    const available =
      row.available_quantity === null || cur?.available === null
        ? null
        : (cur?.available ?? 0) + Number(row.available_quantity);
    summary.set(row.product_id, { available, variantCount: (cur?.variantCount ?? 0) + 1 });
  }
  return summary;
}
