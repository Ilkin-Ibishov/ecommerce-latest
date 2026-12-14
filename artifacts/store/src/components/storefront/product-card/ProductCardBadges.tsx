import { useI18n } from "@/lib/i18n/context";

const BADGE = "inline-flex items-center rounded-[6px] px-2 py-1 text-xs font-semibold leading-none";

/**
 * Status chips in the image's top-left corner (radius 6): a red discount or sale chip, a white
 * "deal of the day" chip, and a white "only N left" chip in the warning colour.
 */
export function ProductCardBadges({
  discount,
  isOnSale,
  isDealOfDay,
  lowStockCount,
  outOfStock,
}: {
  discount: number | null;
  isOnSale?: boolean;
  isDealOfDay?: boolean;
  lowStockCount: number | null;
  outOfStock: boolean;
}) {
  const { t } = useI18n();
  if (outOfStock) return null;
  const chips: Array<{ key: string; className: string; text: string }> = [];
  if (discount) chips.push({ key: "discount", className: "bg-destructive text-white", text: `−${discount}%` });
  else if (isOnSale) chips.push({ key: "sale", className: "bg-destructive text-white", text: t("ProductCard.sale") });
  if (isDealOfDay && !isOnSale) chips.push({ key: "deal", className: "bg-background text-foreground", text: t("HomePage.sections.dealOfDay") });
  if (lowStockCount !== null) {
    chips.push({
      key: "low",
      className: "bg-background text-warning",
      text: t("ProductCard.onlyLeft").replace("{count}", String(lowStockCount)),
    });
  }
  if (chips.length === 0) return null;
  return (
    <div className="pointer-events-none absolute left-2.5 top-2.5 flex flex-col items-start gap-1.5 md:left-3 md:top-3">
      {chips.map((chip) => (
        <span key={chip.key} className={`${BADGE} ${chip.className}`}>
          {chip.text}
        </span>
      ))}
    </div>
  );
}
