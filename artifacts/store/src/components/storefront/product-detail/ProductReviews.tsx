import type { CSSProperties } from "react";
import { Star } from "lucide-react";
import { useI18n } from "@/lib/i18n/context";
import { formatDisplayDate } from "@/lib/az-dates";
import { ReviewForm } from "./ReviewForm";
import { formatReviewCount } from "./StarDisplay";
export interface ReviewItem {
  id: string;
  content: string;
  rating: number | null;
  created_at: string;
  users?: { full_name?: string | null } | null;
}

/**
 * Design D reviews block (Product + MShopReview boards): rating summary and the buyers-only note on
 * the left, the form and the review list on the right; one column on phone.
 */
export function ProductReviews({ productId, comments, avgRating, ratedCount, userId, locale, onSignIn }: {
  productId: string;
  comments: ReviewItem[];
  avgRating: number | null;
  ratedCount: number;
  userId: string | null;
  locale: string;
  onSignIn: () => void;
}) {
  const { t } = useI18n();
  return (
    <section aria-labelledby="product-reviews" className="grid gap-6 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] lg:gap-14">
      <div className="flex flex-col gap-3">
        <h2 id="product-reviews" className="text-xl font-semibold tracking-tight md:text-2xl">
          {t("StoreBrowse.reviews.title")}
          <span className="ml-2 text-base font-medium text-muted-foreground tabular-nums">{comments.length}</span>
        </h2>
        {avgRating != null && (
          <p className="flex items-baseline gap-2">
            <span className="text-4xl font-semibold tabular-nums tracking-tight">{avgRating.toFixed(1)}</span>
            <span className="inline-flex gap-0.5" aria-hidden>
              {[1, 2, 3, 4, 5].map((s) => (
                <Star key={s} size={16} className={s <= Math.round(avgRating) ? "fill-current text-warning" : "text-input"} />
              ))}
            </span>
            <span className="text-sm text-muted-foreground">{formatReviewCount(locale, ratedCount, t)}</span>
          </p>
        )}
        <p className="max-w-[46ch] text-[13px] leading-relaxed text-muted-foreground">{t("StoreBrowse.reviews.note")}</p>
      </div>

      <div className="flex min-w-0 flex-col gap-6">
        <ReviewForm productId={productId} userId={userId} onSignIn={onSignIn} />
        {comments.length === 0 ? (
          <p className="text-[15px] text-text-2">{t("StoreBrowse.reviews.empty")}</p>
        ) : (
          <ul className="flex flex-col">
            {comments.map((c, i) => (
              <li key={c.id} className="d-rise flex flex-col gap-1.5 border-b border-border py-4 first:pt-0" style={{ "--i": Math.min(i, 8) } as CSSProperties}>
                <p className="flex flex-wrap items-center gap-x-2 text-sm">
                  <span className="font-semibold">{c.users?.full_name ?? t("ProductDetail.anonymous")}</span>
                  {c.rating != null && (
                    <span className="inline-flex items-center gap-1 text-muted-foreground">
                      <span aria-hidden>·</span>
                      <Star size={13} className="fill-current text-warning" aria-hidden />
                      <span className="tabular-nums">{c.rating}</span>
                    </span>
                  )}
                  <span className="text-muted-foreground" aria-hidden>·</span>
                  <time dateTime={c.created_at} className="text-muted-foreground">{formatDisplayDate(c.created_at, locale, { year: true })}</time>
                </p>
                <p className="text-[15px] leading-relaxed whitespace-pre-line text-text-2">{c.content}</p>
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}
