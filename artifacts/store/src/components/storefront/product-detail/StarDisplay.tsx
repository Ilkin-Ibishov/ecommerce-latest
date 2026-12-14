import { Star } from "lucide-react";
import { useI18n } from "@/lib/i18n/context";
import { fill } from "../browse/layout";

/** Design D rating line under the product title: "★ 4.7 · 128 rəy". */
export function StarDisplay({ rating, count }: { rating: number; count: number }) {
  const { t } = useI18n();
  return (
    <p className="inline-flex items-center gap-1.5 text-sm text-text-2">
      <Star size={15} className="fill-current text-warning" aria-hidden />
      <span className="font-semibold tabular-nums text-foreground">{rating.toFixed(1)}</span>
      <span aria-hidden>·</span>
      <span>{fill(t("StoreBrowse.reviews.count"), { count })}</span>
    </p>
  );
}
