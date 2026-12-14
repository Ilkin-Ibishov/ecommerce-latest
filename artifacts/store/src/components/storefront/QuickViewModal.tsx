import { useEffect, useCallback } from "react";
import { useQuery } from "@tanstack/react-query";
import { createClient } from "@/lib/supabase/client";
import { Link } from "wouter";
import { cn, getTranslatedField } from "@/lib/utils";
import { useI18n } from "@/lib/i18n/context";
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
export interface QuickViewModalProps {
  productSlug: string;
  open: boolean;
  onClose: () => void;
  triggerRef: React.RefObject<HTMLButtonElement | null>;
  locale: string;
}

interface QuickViewProduct {
  product_id: string;
  slug: string;
  title: string;
  price: number;
  original_price?: number | null;
  image: string | null;
  stock: number;
}

async function fetchQuickViewProduct(
  slug: string,
  locale: string
): Promise<QuickViewProduct | null> {
  const supabase = createClient();
  const { data } = await supabase
    .from("products")
    .select(
      "id, slug, price, original_price, stock, product_images(id, url, alt_text, sort_order), product_translations(id, lang_code, title, description)"
    )
    .eq("slug", slug)
    .single();

  if (!data) return null;

  const { data: availRows } = await (supabase as any)
    .from("product_variant_public_availability")
    .select("available_quantity")
    .eq("product_id", data.id);

  const hasUnlimited = (availRows ?? []).some((r: any) => r.available_quantity === null);
  const totalAvail = hasUnlimited
    ? null
    : (availRows ?? []).reduce((acc: number, r: any) => acc + Number(r.available_quantity), 0);
  const effectiveStock = hasUnlimited
    ? null
    : (availRows && availRows.length > 0 ? totalAvail : (data.stock ?? 0));

  const sortedImages = [...(data.product_images ?? [])].sort(
    (a: any, b: any) => a.sort_order - b.sort_order
  );

  const title = getTranslatedField(
    data.product_translations as any[],
    locale,
    "title",
    "Product"
  );

  return {
    product_id: data.id,
    slug: data.slug,
    title,
    price: data.price,
    original_price: data.original_price,
    image: sortedImages[0]?.url ?? null,
    stock: effectiveStock,
  };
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
}: QuickViewModalProps) {
  const { t } = useI18n();
  const { addItem } = useCart();

  const { data: product, isLoading, isError } = useQuery({
    queryKey: ["quick-view", productSlug],
    queryFn: () => fetchQuickViewProduct(productSlug, locale),
    enabled: open,
  });

  // Return focus to trigger on close
  const handleOpenChange = useCallback(
    (isOpen: boolean) => {
      if (!isOpen) {
        onClose();
        // Defer focus return to allow dialog close animation to complete
        setTimeout(() => {
          triggerRef.current?.focus();
        }, 0);
      }
    },
    [onClose, triggerRef]
  );

  // Also handle Escape-based close from parent `open` prop turning false
  useEffect(() => {
    if (!open) {
      triggerRef.current?.focus();
    }
  }, [open, triggerRef]);

  const hasValidPrice = Boolean(product && Number.isFinite(Number(product.price)) && Number(product.price) > 0);

  const handleAddToCart = useCallback(async () => {
    if (!product || !hasValidPrice) return;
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
  }, [product, hasValidPrice, addItem, t]);

  const onSale = Boolean(product && product.original_price != null && product.original_price > product.price);
  const percent = product && onSale && product.original_price
    ? Math.round(((product.original_price - product.price) / product.original_price) * 100)
    : null;

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent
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
                <span className="absolute top-3 left-3 rounded-md bg-destructive px-2 py-1 text-[13px] font-semibold tabular-nums text-background">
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
                  {product.price.toFixed(2)} AZN
                </span>
                {onSale && product.original_price != null && (
                  <span className="text-[15px] font-medium text-muted-foreground line-through">
                    {product.original_price.toFixed(2)}
                  </span>
                )}
              </p>

              {/* Note: Variant selector placeholder for when variants feature is added */}
              {/* For now, products are treated as single-variant */}

              <div className="flex gap-2 pt-1">
                <AnimatedCartButton
                  onAdd={handleAddToCart}
                  disabled={product.stock === 0 || !hasValidPrice}
                  label={
                    product.stock === 0
                      ? t("StickyBar.outOfStock")
                      : t("StickyBar.addToCart")
                  }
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
