import { useI18n } from "@/lib/i18n/context";
import { fill } from "@/lib/i18n/fill";
import { formatAmount, formatAzn } from "@/lib/format-money";

/**
 * A product's price as cards show it: "From X AZN" when its active variants' prices differ (#785 US-4),
 * else the list price. The caller keeps its own element and styling.
 */
export function PriceText({ price, fromPrice }: { price: number; fromPrice?: number | null }) {
  const { t } = useI18n();
  return <>{fromPrice != null ? fill(t("ProductCard.priceFrom"), { amount: formatAmount(fromPrice) }) : formatAzn(price)}</>;
}
