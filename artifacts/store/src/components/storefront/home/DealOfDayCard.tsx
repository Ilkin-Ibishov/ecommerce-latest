import { useCallback, useEffect, useState } from "react";
import { Link } from "wouter";
import { ArrowRight } from "lucide-react";
import { useI18n } from "@/lib/i18n/context";
import { formatAmount, formatAzn } from "@/lib/format-money";
import { cn, getTranslatedField } from "@/lib/utils";
import { getProxyLogoUrl } from "@/lib/image-proxy";
import { INSTALLMENTS_ENABLED, INSTALLMENT_MONTHS } from "@/lib/features";
import { PriceText } from "@/components/storefront/product-card/PriceText";

function useCountdown(targetHour = 0) {
  const getSecondsLeft = useCallback(() => {
    const now = new Date();
    const target = new Date(now);
    target.setHours(targetHour, 0, 0, 0);
    if (target <= now) target.setDate(target.getDate() + 1);
    return Math.max(0, Math.floor((target.getTime() - now.getTime()) / 1000));
  }, [targetHour]);

  const [seconds, setSeconds] = useState(getSecondsLeft);

  useEffect(() => {
    const interval = setInterval(() => setSeconds(getSecondsLeft()), 1000);
    return () => clearInterval(interval);
  }, [getSecondsLeft]);

  const h = String(Math.floor(seconds / 3600)).padStart(2, "0");
  const m = String(Math.floor((seconds % 3600) / 60)).padStart(2, "0");
  const s = String(seconds % 60).padStart(2, "0");
  return { h, m, s };
}

function CountdownUnit({ value, label }: { value: string; label: string }) {
  return (
    <span className="flex flex-col items-center gap-1">
      <span className="min-w-[3rem] rounded-[10px] bg-background px-2 py-1.5 text-center text-xl font-semibold tabular-nums text-foreground md:text-2xl">
        {value}
      </span>
      <span className="text-xs text-muted-foreground">{label}</span>
    </span>
  );
}

export interface DealProduct {
  slug: string;
  price: number;
  original_price?: number | null;
  /** Lowest variant price when the variants' prices differ (#785 US-4). */
  fromPrice?: number | null;
  product_translations?: Array<Record<string, unknown>> | null;
  product_images?: Array<{ url: string }> | null;
}

/**
 * Deal of the day as a calm two-part banner (Home board): text, countdown to midnight and an
 * accent call to action on a muted panel, the product picture on the other half. The whole
 * panel links to the product, as before.
 */
export function DealOfDayCard({ deal, locale }: { deal: DealProduct; locale: string }) {
  const { t } = useI18n();
  const countdown = useCountdown(0);
  const title = getTranslatedField(deal.product_translations, locale, "title", "Product");
  const image = deal.product_images?.[0]?.url;
  const onSale = deal.fromPrice == null && deal.original_price != null && deal.original_price > deal.price;

  return (
    <section aria-labelledby="home-deal">
      <Link
        href={`/${locale}/products/${deal.slug}`}
        className="group grid overflow-hidden rounded-2xl bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-4 md:grid-cols-2"
      >
        <div className="flex flex-col justify-center gap-4 p-6 md:gap-5 md:p-10 lg:p-12">
          <span className="text-sm font-medium text-destructive">{t("HomePage.sections.dealOfDay")}</span>
          <h2 id="home-deal" className="text-2xl font-semibold leading-tight tracking-[-0.03em] text-foreground md:text-[32px] lg:text-4xl line-clamp-3">
            {title}
          </h2>
          <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1 tabular-nums">
            <p className={cn("text-2xl font-semibold md:text-[28px]", onSale ? "text-destructive" : "text-foreground")}>
              <PriceText price={deal.price} fromPrice={deal.fromPrice} />
            </p>
            {onSale && (
              <p className="text-base text-subtle line-through">{formatAzn(deal.original_price)}</p>
            )}
          </div>
          {INSTALLMENTS_ENABLED && (
            <p className="text-sm text-muted-foreground">
              {t("ProductCard.installment").replace("{amount}", formatAmount(deal.price / INSTALLMENT_MONTHS)).replace("{months}", String(INSTALLMENT_MONTHS))}
            </p>
          )}
          <div className="flex flex-col gap-2">
            <span className="text-sm text-text-2">{t("DealOfDay.dealEndsIn")}</span>
            <span className="flex items-start gap-1.5" role="timer" aria-live="off">
              <CountdownUnit value={countdown.h} label={t("DealOfDay.hoursShort")} />
              <span className="pt-1.5 text-xl font-semibold text-subtle" aria-hidden="true">:</span>
              <CountdownUnit value={countdown.m} label={t("DealOfDay.minutesShort")} />
              <span className="pt-1.5 text-xl font-semibold text-subtle" aria-hidden="true">:</span>
              <CountdownUnit value={countdown.s} label={t("DealOfDay.secondsShort")} />
            </span>
          </div>
          <span className="d-press mt-1 inline-flex h-12 w-fit items-center gap-2 rounded-[10px] bg-primary px-5 text-[15px] font-semibold text-primary-foreground group-hover:bg-primary/90">
            {t("StoreChrome.home.dealCta")}
            <ArrowRight size={16} aria-hidden="true" className="transition-transform duration-200 ease-d group-hover:translate-x-0.5" />
          </span>
        </div>
        {image && (
          <div className="relative min-h-[240px] overflow-hidden bg-secondary md:min-h-[360px]">
            <img
              src={getProxyLogoUrl(image, 800)}
              alt=""
              loading="lazy"
              decoding="async"
              onError={(e) => {
                if (e.currentTarget.getAttribute("src") !== image) e.currentTarget.setAttribute("src", image);
              }}
              className="absolute inset-0 h-full w-full object-cover transition-transform duration-[400ms] ease-d motion-safe:group-hover:scale-[1.03]"
            />
          </div>
        )}
      </Link>
    </section>
  );
}
