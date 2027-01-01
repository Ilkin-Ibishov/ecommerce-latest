import { Star } from "lucide-react";
import { useI18n } from "@/lib/i18n/context";
import { fill } from "@/lib/i18n/fill";
import { pluralKey } from "@/lib/i18n/plural";

const REVIEW_COUNT_KEYS = {
  one: "StoreBrowse.reviews.countOne",
  few: "StoreBrowse.reviews.countFew",
  many: "StoreBrowse.reviews.count",
} as const;

/** Formats a product review count with locale-appropriate singular/plural grammar. */
export function formatReviewCount(
  locale: string | undefined,
  count: number,
  t: (key: string) => string,
): string {
  return fill(t(pluralKey(locale, count, REVIEW_COUNT_KEYS)), { count });
}

/** Design D rating line under the product title: "★ 4.7 · 128 rəy". */
export function StarDisplay({ rating, count, href }: { rating: number; count: number; href?: string }) {
  const { t, locale } = useI18n();
  const content = (
    <>
      <Star size={15} className="fill-current text-warning" aria-hidden />
      <span className="font-semibold tabular-nums text-foreground">{rating.toFixed(1)}</span>
      <span aria-hidden>·</span>
      <span>{formatReviewCount(locale, count, t)}</span>
    </>
  );
  if (href) {
    return (
      <a
        href={href}
        className="inline-flex w-fit items-center gap-1.5 rounded-sm text-sm text-text-2 transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        {content}
      </a>
    );
  }
  return <p className="inline-flex items-center gap-1.5 text-sm text-text-2">{content}</p>;
}
