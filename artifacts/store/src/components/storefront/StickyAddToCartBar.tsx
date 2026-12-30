import { useState, useEffect, useCallback } from "react";
import { Check } from "lucide-react";
import { useCart } from "@/lib/cart/context";
import { cartItemKey } from "@/lib/cart/validation";
import { useI18n } from "@/lib/i18n/context";
import { formatAmount, formatAzn } from "@/lib/format-money";
import { toastCartAdd } from "@/hooks/use-toast";
import { cn } from "@/lib/utils";
import { StickyActionBar } from "@/components/ui/sticky-action-bar";
import { AnimatedCartButton } from "./AnimatedCartButton";
import { ProxiedImage } from "./product-detail/ProxiedImage";

interface StickyAddToCartBarProps {
  product: {
    product_id: string;
    variant_id?: string | null;
    variant_label?: string | null;
    slug: string;
    title: string;
    price: number;
    /** Price before the sale, shown struck through; null when not on sale. */
    original_price?: number | null;
    image: string | null;
    stock: number | null;
  };
  primaryCtaRef: React.RefObject<HTMLElement | null>;
  disabled?: boolean;
}

/**
 * StickyAddToCartBar — fixed bottom bar that appears when the primary CTA
 * scrolls out of view on viewports below 1024px.
 *
 * It sits above MobileBottomNav on phones and is hidden from lg up.
 */
export function StickyAddToCartBar({ product, primaryCtaRef, disabled = false }: StickyAddToCartBarProps) {
  const [visible, setVisible] = useState(false);
  const { addItem, getItemQty } = useCart();
  const { t } = useI18n();
  const lineKey = cartItemKey({ product_id: product.product_id, variant_id: product.variant_id ?? null });
  const cartQty = getItemQty(lineKey);
  const isInCart = cartQty > 0;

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
  const outOfStock = product.stock === 0;
  const onSale = product.original_price != null && product.original_price > Number(product.price);

  const handleAdd = useCallback(() => {
    if (!hasValidPrice || isInCart) return;
    if (addItem(
      {
        product_id: product.product_id,
        ...(product.variant_id ? { variant_id: product.variant_id } : {}),
        ...(product.variant_label ? { variant_label: product.variant_label } : {}),
        slug: product.slug,
        title: product.title,
        price: Number(product.price),
        ...(onSale ? { original_price: Number(product.original_price) } : {}),
        image: product.image,
      },
      1
    )) {
      toastCartAdd(t, product.variant_label ? `${product.title} (${product.variant_label})` : product.title);
    }
  }, [addItem, hasValidPrice, isInCart, onSale, product, t]);

  return (
    <StickyActionBar
      nav="store"
      placement="fixed"
      className={cn(
        "shadow-[0_-8px_24px_-12px] shadow-foreground/15 lg:hidden",
        "transition-[translate,visibility] duration-[260ms] ease-(--ease-d) motion-reduce:transition-none",
        visible ? "visible translate-y-0" : "invisible translate-y-full",
      )}
      aria-hidden={!visible}
    >
      <div className="mx-auto flex max-w-[1296px] items-center gap-3 md:px-2">
        {product.image && (
          <div className="size-11 shrink-0 overflow-hidden rounded-lg bg-muted">
            <ProxiedImage src={product.image} preset="thumbnail" alt="" loading="lazy" className="h-full w-full object-cover" />
          </div>
        )}
        <div className="flex min-w-0 flex-1 flex-col">
          <span className="truncate text-sm font-medium">
            {product.title}
            {product.variant_label ? <span className="text-muted-foreground"> · {product.variant_label}</span> : null}
          </span>
          <span className="flex items-baseline gap-2 tabular-nums">
            <span className={cn("text-[15px] font-semibold", onSale && "text-destructive")}>{formatAzn(product.price)}</span>
            {onSale && <span className="text-xs text-muted-foreground line-through">{formatAmount(product.original_price)}</span>}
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
        ) : isInCart ? (
          <button
            type="button"
            disabled
            aria-disabled="true"
            className="inline-flex h-11 shrink-0 items-center justify-center gap-1.5 rounded-[10px] bg-success px-4 text-sm font-semibold text-background focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
          >
            <Check size={14} aria-hidden="true" />
            <span className="truncate">
              {cartQty > 1 ? `${t("StoreBrowse.product.inCart")} (${cartQty})` : t("StoreBrowse.product.inCart")}
            </span>
          </button>
        ) : (
          <AnimatedCartButton
            onAdd={handleAdd}
            disabled={disabled}
            label={t("StickyBar.addToCart")}
            successLabel={t("StoreBrowse.product.inCart")}
            size="sm"
            className="h-11 shrink-0"
          />
        )}
      </div>
    </StickyActionBar>
  );
}
