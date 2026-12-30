/** Extracts distinct product IDs whose signal variant status is not "out" (i.e. running low with stock > 0). */
export function extractLowStockProductIds(
  variants: ReadonlyArray<{ product_id?: string | null; status?: string | null }>,
): Set<string> {
  return new Set(
    variants
      .filter((v): v is { product_id: string; status?: string | null } =>
        v.status !== "out" && typeof v.product_id === "string",
      )
      .map((v) => v.product_id),
  );
}
