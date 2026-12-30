import { useEffect, useCallback, useRef } from "react";
import { useLocation } from "wouter";
import { useQuery } from "@tanstack/react-query";
import { fetchQuickViewProduct } from "@/lib/queries/quick-view";
import { Link } from "wouter";
import { cn } from "@/lib/utils";
import { useI18n } from "@/lib/i18n/context";
import { formatAmount } from "@/lib/format-money";
import { useOptionalSettings } from "@/lib/settings/context";
import { useCart } from "@/lib/cart/context";
import { toastCartAdd } from "@/hooks/use-toast";
import { AnimatedCartButton } from "./AnimatedCartButton";
import { Skeleton } from "@/components/ui/skeleton";
import { ProxiedImage } from "./product-detail/ProxiedImage";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

import { fill } from "@/lib/i18n/fill";
import { PriceText } from "./product-card/PriceText";
import { needsOptionChoice, resolveProductCtaLabel } from "@/lib/storefront/option-choice";

export interface QuickViewModalProps {
  productSlug: string;
  open: boolean;
  onClose: () => void;
  triggerRef: React.RefObject<HTMLButtonElement | null>;
  locale: string;
  variantCount?: number | null;
  /** Lowest variant price when the variants' prices differ (#785 US-4). */
  fromPrice?: number | null;
}

function QuickViewSkeleton() {
  return (
    <div aria-hidden className="d-fade flex flex-col">
      <Skeleton className="h-[300px] w-full rounded-none" />
      <div className="flex flex-col gap-3 p-5">
        <Skeleton className="h-6 w-3/4 rounded" />
        <Skeleton className="h-7 w-1/3 rounded" />
        <Skeleton className="h-12 w-full rounded-[10px]" />
      </div>
    </div>
  );
}

export function QuickViewModal({
  productSlug,
  open,
  onClose,
  triggerRef,
  locale,
  variantCount,
  fromPrice,
}: QuickViewModalProps) {
  const { t } = useI18n();
  const [, setLocation] = useLocation();
  const settings = useOptionalSettings();
  const { addItem } = useCart();

  const { data: product, isLoading, isError } = useQuery({
    queryKey: ["quick-view", productSlug, locale],
    queryFn: () => fetchQuickViewProduct(productSlug, locale),
    enabled: open,
  });

  const handleOpenChange = useCallback(
    (isOpen: boolean) => {
      if (!isOpen) {
        onClose();
      }
    },
    [onClose]
  );

  // Return focus to trigger only when transitioning from open -> closed (never on initial mount)
  const wasOpenRef = useRef(open);
  useEffect(() => {
    const justClosed = wasOpenRef.current && !open;
    wasOpenRef.current = open;
    if (!justClosed) return;
    const timer = setTimeout(() => {
      triggerRef.current?.focus();
    }, 0);
    return () => clearTimeout(timer);
  }, [open, triggerRef]);

  const hasValidPrice = Boolean(product && Number.isFinite(Number(product.price)) && Number(product.price) > 0);
  const chooseOptions = needsOptionChoice(variantCount);
  const onSale = Boolean(fromPrice == null && product && product.original_price != null && product.original_price > product.price);

  const handleAddToCart = useCallback(async () => {
    if (!product) return;
    if (chooseOptions) {
      onClose();
      setLocation(`/${locale}/products/${product.slug}`);
      return;
    }
    if (!hasValidPrice) return;
    if (addItem(
      {
        product_id: product.product_id,
        slug: product.slug,
        title: product.title,
        price: Number(product.price),
        ...(onSale ? { original_price: Number(product.original_price) } : {}),
        image: product.image,
      },
      1
    )) {
      toastCartAdd(t, product.title);
    }
  }, [product, hasValidPrice, onSale, addItem, t, chooseOptions, onClose, setLocation, locale]);

  const threshold = settings?.free_delivery_threshold_azn ?? null;
  const hasFreeDelivery =
    settings != null &&
    settings.delivery_fee_azn !== null &&
    threshold !== null &&
    Number(threshold) > 0;

  const percent = product && onSale && product.original_price
    ? Math.round(((product.original_price - product.price) / product.original_price) * 100)
    : null;

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent
        aria-describedby={undefined}
        className={cn(
          "d-rise w-[calc(100%-2rem)] max-w-[440px] gap-0 overflow-hidden rounded-2xl border-0 p-0 shadow-2xl sm:max-w-[440px] sm:rounded-2xl",
          // The dialog's own close button sits on the photo: a round white button.
          "[&>button:last-child]:top-3 [&>button:last-child]:right-3 [&>button:last-child]:flex [&>button:last-child]:size-10 [&>button:last-child]:items-center [&>button:last-child]:justify-center [&>button:last-child]:rounded-full [&>button:last-child]:bg-background/95 [&>button:last-child]:text-foreground [&>button:last-child]:opacity-100 [&>button:last-child]:shadow-sm",
        )}
      >
        <DialogHeader className="sr-only">
          <DialogTitle>{t("QuickView.modalTitle")}</DialogTitle>
        </DialogHeader>

        {isLoading && <QuickViewSkeleton />}

        {isError && (
          <div className="px-6 py-12 text-center">
            <p className="text-sm text-destructive">
              {t("QuickView.loadError")}
            </p>
          </div>
        )}

        {product && !isLoading && !isError && (
          <div className="flex flex-col">
            <div className="relative h-[300px] bg-muted">
              {product.image ? (
                <ProxiedImage src={product.image} preset="gallery" alt={product.title} className="d-fade h-full w-full object-cover" />
              ) : (
                <div className="flex h-full items-center justify-center">
                  <span className="text-xs text-muted-foreground">{t("Aria.noImage")}</span>
                </div>
              )}
              {percent !== null && percent > 0 && (
                <span className="absolute top-3 left-3 rounded-md bg-destructive px-2 py-1 text-[13px] font-semibold tabular-nums text-destructive-foreground">
                  {fill(t("StoreBrowse.product.discount"), { percent })}
                </span>
              )}
            </div>

            <div className="flex flex-col gap-3 p-5">
              <h3 className="line-clamp-2 text-lg leading-snug font-semibold">
                {product.title}
              </h3>

              <p className="flex items-baseline gap-2 tabular-nums">
                <span className={cn("text-[22px] font-semibold", onSale && "text-destructive")}>
                  <PriceText price={product.price} fromPrice={fromPrice} />
                </span>
                {onSale && product.original_price != null && (
                  <span className="text-[15px] font-medium text-muted-foreground line-through">
                    {formatAmount(product.original_price)}
                  </span>
                )}
              </p>

              {/* Note: Variant selector placeholder for when variants feature is added */}
              {/* For now, products are treated as single-variant */}

              {hasFreeDelivery && (
                <p className="text-sm text-muted-foreground">
                  {fill(t("StoreBrowse.product.freeDelivery"), { amount: formatAmount(threshold) })}
                </p>
              )}

              <div className="flex gap-2 pt-1">
                <AnimatedCartButton
                  onAdd={handleAddToCart}
                  disabled={product.stock === 0 || !hasValidPrice}
                  label={resolveProductCtaLabel(t, {
                    chooseOptions,
                    outOfStock: product.stock === 0,
                    addToCartKey: "StickyBar.addToCart",
                  })}
                  successLabel={t("StoreBrowse.product.inCart")}
                  size="md"
                  className="min-w-0 flex-1"
                />
                <Link
                  href={`/${locale}/products/${product.slug}`}
                  onClick={() => onClose()}
                  className="d-press inline-flex h-12 shrink-0 items-center rounded-[10px] border border-input px-4 text-sm font-semibold transition-colors hover:border-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  {t("StoreBrowse.quickView.details")}
                </Link>
              </div>
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
