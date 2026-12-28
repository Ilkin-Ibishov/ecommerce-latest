import { useEffect, useState, useRef, useCallback } from "react";
import { Link } from "wouter";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { withFromPrice } from "@/lib/queries/storefront-reads";
import { PriceText } from "@/components/storefront/product-card/PriceText";
import { useI18n } from "@/lib/i18n/context";
import { getProxyUrl } from "@/lib/image-proxy";
import { getTranslatedField } from "@/lib/utils";

const STORAGE_KEY = "ilk_recently_viewed";
const MAX_ITEMS = 8;

export function trackView(productId: string) {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    const ids: string[] = raw ? JSON.parse(raw) : [];
    const filtered = ids.filter((id) => id !== productId);
    const updated = [productId, ...filtered].slice(0, MAX_ITEMS);
    localStorage.setItem(STORAGE_KEY, JSON.stringify(updated));
  } catch {}
}

export function getRecentlyViewedIds(): string[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return raw ? JSON.parse(raw) : [];
  } catch {
    return [];
  }
}

export default function RecentlyViewed({ locale, excludeId }: { locale: string; excludeId?: string }) {
  const [products, setProducts] = useState<any[]>([]);
  const [canScrollLeft, setCanScrollLeft] = useState(false);
  const [canScrollRight, setCanScrollRight] = useState(false);
  const scrollRef = useRef<HTMLDivElement>(null);
  const { t } = useI18n();

  useEffect(() => {
    const ids = getRecentlyViewedIds().filter((id) => id !== excludeId);
    if (ids.length === 0) return;
    const supabase = createClient();
    supabase
      .from("products")
      .select("id, slug, price, stock, is_on_sale, product_images(*), product_translations(*)")
      .in("id", ids.slice(0, 8))
      .eq("status", "active")
      .gt("price", 0)
      .then(({ data }: any) => {
        if (!data) return;
        const ordered = ids.map((id) => data.find((p: any) => p.id === id)).filter(Boolean);
        return withFromPrice(supabase, ordered).then(setProducts);
      });
  }, [excludeId]);

  const updateArrows = useCallback(() => {
    const el = scrollRef.current;
    if (!el) return;
    const { scrollLeft, scrollWidth, clientWidth } = el;
    const hasOverflow = scrollWidth > clientWidth;
    setCanScrollLeft(hasOverflow && scrollLeft > 0);
    setCanScrollRight(hasOverflow && scrollLeft + clientWidth < scrollWidth - 1);
  }, []);

  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;

    updateArrows();

    el.addEventListener("scroll", updateArrows, { passive: true });

    const resizeObserver = new ResizeObserver(() => {
      updateArrows();
    });
    resizeObserver.observe(el);

    return () => {
      el.removeEventListener("scroll", updateArrows);
      resizeObserver.disconnect();
    };
  }, [products, updateArrows]);

  const scrollByPage = (direction: "left" | "right") => {
    const el = scrollRef.current;
    if (!el) return;
    const scrollAmount = direction === "left" ? -el.clientWidth : el.clientWidth;
    el.scrollBy({ left: scrollAmount, behavior: "smooth" });
  };

  if (products.length === 0) return null;

  const getTitle = (p: any) =>
    getTranslatedField(p.product_translations, locale, "title", "");

  return (
    <section aria-label={t("RecentlyViewed.title")} className="mt-10 border-t border-border pt-10">
      <h2 className="mb-5 text-xl font-semibold tracking-[-0.02em] text-foreground md:text-[26px]">{t("RecentlyViewed.title")}</h2>
      <div className="relative group">
        {/* Left Arrow */}
        {canScrollLeft && (
          <button
            type="button"
            onClick={() => scrollByPage("left")}
            aria-label={t("RecentlyViewed.previous")}
            className="d-press absolute left-0 top-1/2 z-10 hidden size-11 -translate-y-1/2 items-center justify-center rounded-full border border-input bg-background text-foreground opacity-0 transition-opacity duration-200 hover:bg-muted focus-visible:opacity-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring group-hover:opacity-100 md:flex md:size-9"
          >
            <ChevronLeft size={18} aria-hidden="true" />
          </button>
        )}

        {/* Scroll Container */}
        <div
          ref={scrollRef}
          className="flex snap-x snap-mandatory gap-4 overflow-x-auto overscroll-x-contain pb-2 motion-safe:scroll-smooth"
        >
          {products.map((p: any) => {
            const rawImage = p.product_images?.[0]?.url as string | undefined;
            return (
              <Link
                key={p.id}
                href={`/${locale}/products/${p.slug}`}
                className="d-press group/card flex w-36 shrink-0 snap-start flex-col gap-2.5 rounded-xl text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-4"
              >
                <div className="aspect-[4/5] overflow-hidden rounded-xl bg-muted">
                  {rawImage ? (
                    <img
                      src={getProxyUrl(rawImage, "thumbnail")}
                      alt={getTitle(p)}
                      loading="lazy"
                      className="h-full w-full object-cover motion-safe:transition-transform motion-safe:duration-[400ms] motion-safe:ease-d motion-safe:group-hover/card:scale-[1.03]"
                      onError={(e) => {
                        if (e.currentTarget.src !== rawImage) {
                          e.currentTarget.src = rawImage;
                        }
                      }}
                    />
                  ) : (
                    <div className="flex h-full w-full items-center justify-center text-xs text-muted-foreground">
                      {t("Aria.noImage")}
                    </div>
                  )}
                </div>
                <div className="flex flex-col gap-1 px-0.5">
                  <p className="line-clamp-2 text-sm font-medium leading-snug text-foreground">
                    {getTitle(p)}
                  </p>
                  <p className="tabular text-[15px] font-semibold text-foreground">
                    <PriceText price={p.price} fromPrice={p.fromPrice} />
                  </p>
                </div>
              </Link>
            );
          })}
        </div>

        {/* Right Arrow */}
        {canScrollRight && (
          <button
            type="button"
            onClick={() => scrollByPage("right")}
            aria-label={t("RecentlyViewed.next")}
            className="d-press absolute right-0 top-1/2 z-10 hidden size-11 -translate-y-1/2 items-center justify-center rounded-full border border-input bg-background text-foreground opacity-0 transition-opacity duration-200 hover:bg-muted focus-visible:opacity-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring group-hover:opacity-100 md:flex md:size-9"
          >
            <ChevronRight size={18} aria-hidden="true" />
          </button>
        )}
      </div>
    </section>
  );
}
