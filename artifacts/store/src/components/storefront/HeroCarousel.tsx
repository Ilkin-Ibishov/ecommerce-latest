import { apiFetch } from "@/lib/api-client";
import { useEffect, useState, useRef, useCallback } from "react";
import { Link } from "wouter";
import { ArrowRight } from "lucide-react";
import { useReducedMotion } from "@/lib/hooks/useReducedMotion";
import { getHeroImageAttrs } from "@/lib/image-proxy";
import { useI18n } from "@/lib/i18n/context";
import { formatAzn } from "@/lib/format-money";
import { cn } from "@/lib/utils";
import { HeroControls } from "@/components/storefront/home/HeroControls";
import type { HomeBanner } from "@/components/storefront/home/useHomeData";

import { dButtonVariants } from "@/components/ui/button";
export type Banner = HomeBanner;

/** A product shown on the static hero's picture when the shop has no banners. */
export interface HeroSpotlight {
  title: string;
  price: number;
  image: string;
  href: string;
}

const AUTOPLAY_MS = 5000;

const HEADLINE = "text-balance text-[clamp(2.125rem,1.4rem+2.2vw,3.5rem)] font-semibold leading-[1.12] tracking-[-0.03em] text-foreground";
const CTA = cn(dButtonVariants({ size: "xl" }), "min-w-[8.5rem] px-7");
const LINK =
  "group inline-flex items-center gap-1.5 text-base font-medium text-foreground underline decoration-foreground/35 underline-offset-4 transition-colors duration-200 ease-d hover:decoration-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:rounded-sm";
const SETTLE = "motion-safe:animate-[d-settle_1400ms_var(--d-ease)_both]";

interface HeroCarouselProps {
  locale: string;
  spotlight?: HeroSpotlight | null;
  banners?: Banner[];
}

/**
 * Home hero (Home board): text on the left (5 fr), a large picture on the right (7 fr); stacked
 * with the picture first below lg. Banners from GET /banners cross-fade every 5 s; autoplay
 * pauses on hover or focus and never runs for reduced motion. With no banners, the static
 * hero shows, with a spotlight product on its picture when one is given.
 */
export default function HeroCarousel({ locale, spotlight, banners: bannersProp }: HeroCarouselProps) {
  const { t } = useI18n();
  const reduceMotion = useReducedMotion();
  const [fetchedBanners, setFetchedBanners] = useState<Banner[]>([]);
  const banners = bannersProp ?? fetchedBanners;
  const [current, setCurrent] = useState(0);
  const [paused, setPaused] = useState(false);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (bannersProp !== undefined) return;
    apiFetch("/banners")
      .then((r) => r.ok ? r.json() : Promise.reject())
      .then((data) => { if (Array.isArray(data) && data.length > 0) setFetchedBanners(data); })
      .catch(() => {});
  }, [bannersProp]);

  const next = useCallback(() => setCurrent((c) => (c + 1) % (banners.length || 1)), [banners.length]);
  const prev = useCallback(() => setCurrent((c) => (c - 1 + banners.length) % (banners.length || 1)), [banners.length]);

  useEffect(() => {
    if (paused || reduceMotion || banners.length <= 1) return;
    timerRef.current = setTimeout(next, AUTOPLAY_MS);
    return () => { if (timerRef.current) clearTimeout(timerRef.current); };
  }, [current, paused, reduceMotion, banners.length, next]);

  useEffect(() => {
    if (current >= banners.length && banners.length > 0) setCurrent(0);
  }, [banners.length, current]);

  const products = `/${locale}/products`;
  const banner = banners.length > 0 ? banners[Math.min(current, banners.length - 1)] : null;
  const ctaHref = banner?.cta_url
    ? (banner.cta_url.startsWith("/") ? banner.cta_url : `/${locale}/${banner.cta_url.replace(/^\//, "")}`)
    : null;

  return (
    <section
      data-hero=""
      className="grid gap-6 pt-2 md:gap-8 md:pt-5 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] lg:items-end lg:gap-10 lg:pt-6"
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      onFocus={() => setPaused(true)}
      onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setPaused(false); }}
    >
      <div data-hero-text="" className="relative order-2 flex flex-col gap-5 lg:order-1 lg:gap-6 lg:pb-6">
        {banner ? (
          <div key={banner.id} className="d-fade flex flex-col gap-4 lg:gap-5" aria-live={paused ? "polite" : "off"}>
            <h1 className={cn(HEADLINE, "line-clamp-4")}>{banner.title}</h1>
            {banner.subtitle && (
              <p className="max-w-[26rem] text-base leading-relaxed text-text-2 md:text-[17px] line-clamp-3">{banner.subtitle}</p>
            )}
            <div className="flex flex-wrap items-center gap-x-5 gap-y-3 pt-1">
              {banner.cta_text && ctaHref ? (
                <>
                  <Link href={ctaHref} className={CTA}>{banner.cta_text}</Link>
                  <Link href={products} className={LINK}>
                    {t("StoreBrowse.search.browseAll")}
                    <ArrowRight size={16} strokeWidth={1.75} aria-hidden="true" className="transition-transform duration-200 ease-d group-hover:translate-x-0.5" />
                  </Link>
                </>
              ) : (
                <Link href={products} className={CTA}>{t("HomePage.hero.cta")}</Link>
              )}
            </div>
          </div>
        ) : (
          <div className="hero-rise flex flex-col gap-4 lg:gap-5">
            <h1 className={HEADLINE}>{t("HomePage.hero.title")}</h1>
            <p className="max-w-[26rem] text-base leading-relaxed text-text-2 md:text-[17px]">{t("HomePage.hero.subtitle")}</p>
            <div className="flex flex-wrap items-center gap-x-5 gap-y-3 pt-1">
              <Link href={products} className={CTA}>{t("HomePage.hero.cta")}</Link>
              <Link href={`/${locale}/categories`} className={LINK}>
                {t("StoreBrowse.search.browseCategories")}
                <ArrowRight size={16} strokeWidth={1.75} aria-hidden="true" className="transition-transform duration-200 ease-d group-hover:translate-x-0.5" />
              </Link>
            </div>
          </div>
        )}
        {banners.length > 1 && (
          <HeroControls count={banners.length} current={current} onPrev={prev} onNext={next} onPick={setCurrent} />
        )}
      </div>

      <div data-hero-media="" className="relative order-1 aspect-[4/3] overflow-hidden rounded-xl bg-muted sm:aspect-[16/9] lg:order-2 lg:aspect-auto lg:h-[480px]">
        {banners.length > 0 ? (
          banners.map((b, i) => (
            <div
              key={b.id}
              aria-hidden={i !== current}
              className={cn("absolute inset-0 transition-opacity duration-700 ease-d", i === current ? "z-10 opacity-100" : "z-0 opacity-0")}
            >
              {b.image_url ? (
                <img
                  {...getHeroImageAttrs(b.image_url)}
                  alt={b.title}
                  draggable={false}
                  decoding="async"
                  fetchPriority={i === current ? "high" : "low"}
                  loading={i === current ? "eager" : "lazy"}
                  onError={(e) => {
                    if (e.currentTarget.src !== b.image_url) {
                      e.currentTarget.removeAttribute("srcset");
                      e.currentTarget.src = b.image_url!;
                    }
                  }}
                  className={cn("h-full w-full object-cover", i === current && SETTLE)}
                />
              ) : (
                <div className="h-full w-full bg-gradient-to-br from-muted to-secondary" />
              )}
            </div>
          ))
        ) : spotlight ? (
          <>
            <img
              {...getHeroImageAttrs(spotlight.image)}
              alt=""
              decoding="async"
              fetchPriority="high"
              onError={(e) => {
                if (e.currentTarget.src !== spotlight.image) {
                  e.currentTarget.removeAttribute("srcset");
                  e.currentTarget.src = spotlight.image;
                }
              }}
              className={cn("h-full w-full object-cover", SETTLE)}
            />
            <Link
              href={spotlight.href}
              data-hero-spotlight=""
              className="d-press absolute bottom-4 left-4 flex max-w-[calc(100%-2rem)] flex-col gap-0.5 rounded-[10px] bg-background/90 px-3.5 py-2.5 text-sm backdrop-blur-sm hover:bg-background focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring md:bottom-5 md:left-5"
            >
              <strong className="truncate font-semibold text-foreground">{spotlight.title}</strong>
              <span className="tabular-nums text-text-2">{formatAzn(spotlight.price)}</span>
            </Link>
          </>
        ) : (
          <div className={cn("h-full w-full bg-gradient-to-br from-secondary via-muted to-primary/15", SETTLE)} aria-hidden="true" />
        )}
      </div>
    </section>
  );
}
