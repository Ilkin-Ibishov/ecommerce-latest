import { useState, useEffect, useCallback } from "react";
import { useCart } from "@/lib/cart/context";
import { useI18n } from "@/lib/i18n/context";
import { toastCartAdd } from "@/hooks/use-toast";
import { cn } from "@/lib/utils";
import { AnimatedCartButton } from "./AnimatedCartButton";
import { ProxiedImage } from "./product-detail/ProxiedImage";

interface StickyAddToCartBarProps {
  product: {
    product_id: string;
    slug: string;
    title: string;
    price: number;
    /** Price before the sale, shown struck through; null when not on sale. */
    original_price?: number | null;
    image: string | null;
    stock: number | null;
  };
  primaryCtaRef: React.RefObject<HTMLElement | null>;
}

/**
 * StickyAddToCartBar — fixed bottom bar that appears when the primary CTA
 * scrolls out of view on viewports below 1024px.
 *
 * Positioning:
 * - Below md (< 768px): bottom offset accounts for MobileBottomNav (h-16 = 4rem) + safe area
 * - md+ (≥ 768px): MobileBottomNav is hidden (md:hidden), so bar sits at bottom: 0
 * - lg+ (≥ 1024px): bar is hidden entirely (lg:hidden)
 *
 * z-index: 45 — above page content (z-40), below MobileBottomNav (z-50) and modals (z-50+)
 */
export function StickyAddToCartBar({ product, primaryCtaRef }: StickyAddToCartBarProps) {
  const [visible, setVisible] = useState(false);
  const { addItem } = useCart();
  const { t } = useI18n();

  useEffect(() => {
    const target = primaryCtaRef.current;
    if (!target) return;

    // Only observe on viewports < 1024px
    const mediaQuery = window.matchMedia("(min-width: 1024px)");
    if (mediaQuery.matches) return;

    const observer = new IntersectionObserver(
      ([entry]) => {
        // Show bar when primary CTA is NOT intersecting (scrolled out of view)
        setVisible(!entry.isIntersecting);
      },
      { threshold: 0 }
    );

    observer.observe(target);

    // Cleanup on media change (if user resizes past lg breakpoint)
    const handleMediaChange = (e: MediaQueryListEvent) => {
      if (e.matches) {
        setVisible(false);
        observer.disconnect();
      } else {
        observer.observe(target);
      }
    };

    mediaQuery.addEventListener("change", handleMediaChange);

    return () => {
      observer.disconnect();
      mediaQuery.removeEventListener("change", handleMediaChange);
    };
  }, [primaryCtaRef]);

  const hasValidPrice = Number.isFinite(Number(product.price)) && Number(product.price) > 0;

  const handleAdd = useCallback(() => {
    if (!hasValidPrice) return;
    if (addItem(
      {
        product_id: product.product_id,
        slug: product.slug,
        title: product.title,
        price: Number(product.price),
        image: product.image,
      },
      1
    )) {
      toastCartAdd(t, product.title);
    }
  }, [addItem, hasValidPrice, product, t]);

  const outOfStock = product.stock === 0;
  const onSale = product.original_price != null && product.original_price > Number(product.price);

  return (
    <div
      className={cn(
        "fixed right-0 left-0 z-[45] lg:hidden",
        "bottom-[calc(4rem+env(safe-area-inset-bottom,0px))] md:bottom-0",
        "border-t border-border bg-background/95 shadow-[0_-8px_24px_-12px] shadow-foreground/15 backdrop-blur",
        "transition-[translate,visibility] duration-[260ms] ease-(--ease-d) motion-reduce:transition-none",
        visible ? "visible translate-y-0" : "invisible translate-y-full",
      )}
      aria-hidden={!visible}
    >
      <div className="mx-auto flex max-w-[1296px] items-center gap-3 px-4 py-2.5 md:px-6">
        {product.image && (
          <div className="size-11 shrink-0 overflow-hidden rounded-lg bg-muted">
            <ProxiedImage src={product.image} preset="thumbnail" alt="" loading="lazy" className="h-full w-full object-cover" />
          </div>
        )}
        <div className="flex min-w-0 flex-1 flex-col">
          <span className="truncate text-sm font-medium">{product.title}</span>
          <span className="flex items-baseline gap-2 tabular-nums">
            <span className={cn("text-[15px] font-semibold", onSale && "text-destructive")}>{Number(product.price).toFixed(2)} AZN</span>
            {onSale && <span className="text-xs text-muted-foreground line-through">{Number(product.original_price).toFixed(2)}</span>}
          </span>
        </div>

        {outOfStock || !hasValidPrice ? (
          <button
            type="button"
            disabled
            className="inline-flex h-11 shrink-0 cursor-not-allowed items-center justify-center rounded-[10px] bg-muted px-4 text-sm font-semibold text-muted-foreground"
          >
            {t("StickyBar.outOfStock")}
          </button>
        ) : (
          <AnimatedCartButton
            onAdd={handleAdd}
            label={t("StickyBar.addToCart")}
            successLabel={t("StoreBrowse.product.inCart")}
            size="sm"
            className="h-11 shrink-0"
          />
        )}
      </div>
    </div>
  );
}
