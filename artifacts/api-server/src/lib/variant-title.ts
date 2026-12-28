/** One `variant_option_values` embed row, as PostgREST returns it for product_variants. */
export type VariantOptionEmbedRow = {
  product_option_values?: { value?: string; product_option_types?: { name?: string; sort_order?: number } | null } | null;
};

/**
 * The option label stored in `variant_title_snapshot`: the variant's option values, ordered by option type
 * sort_order then name, joined with " · "; the product title when the variant has no option values.
 * Shared by online checkout (services/order-quote.ts) and phone/manual orders (services/order-lines-price.ts).
 */
export function variantTitle(optionValues: unknown, productTitle: string): string {
  const labels = Array.isArray(optionValues)
    ? (optionValues as VariantOptionEmbedRow[])
        .map((vo) => ({
          value: vo.product_option_values?.value ?? "",
          name: vo.product_option_values?.product_option_types?.name ?? "",
          order: vo.product_option_values?.product_option_types?.sort_order ?? 0,
        }))
        .filter((x) => Boolean(x.value))
        .sort((a, b) => a.order - b.order || a.name.localeCompare(b.name))
        .map((x) => x.value)
    : [];
  return labels.length > 0 ? labels.join(" · ") : productTitle;
}
