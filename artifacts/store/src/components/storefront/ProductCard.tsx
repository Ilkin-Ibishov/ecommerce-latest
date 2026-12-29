import { INSTALLMENTS_ENABLED, INSTALLMENT_MONTHS } from "@/lib/features";
import { useState, useRef, Suspense } from "react";
import { Link, useLocation } from "wouter";
import { Star } from "lucide-react";
import { useCart } from "@/lib/cart/context";
import { useI18n } from "@/lib/i18n/context";
import { formatAmount, formatAzn } from "@/lib/format-money";
import { getProxyUrl } from "@/lib/image-proxy";
import { cn } from "@/lib/utils";
import { PriceText } from "./product-card/PriceText";
import { toastCartAdd } from "@/hooks/use-toast";
import { resolveProductStock } from "@/lib/stock-decision";
import { needsOptionChoice } from "@/lib/storefront/option-choice";
import { lazyPage } from "@/lib/lazy-page";
import { ProductCardBadges } from "./product-card/ProductCardBadges";
import { ProductCardActions } from "./product-card/ProductCardActions";

// Loaded on the first quick view, not with every product grid: the dialog and its scroll lock cost ~20 KB.
const QuickViewModal = lazyPage(() => import("./QuickViewModal").then((m) => ({ default: m.QuickViewModal })));

interface Props {
  slug: string;
  title: string;
  price: number;
  originalPrice?: number | null;
  image: string | null;
  isOnSale?: boolean;
  isDealOfDay?: boolean;
  stock?: number | null;
  availableStock?: number | null;
  available_quantity?: number | null;
  locale: string;
  rating?: number | null;
  ratingCount?: number;
  brand?: string | null;
  productId?: string;
  headingLevel?: 2 | 3;
  /** Active variant count from the availability rows; more than one means the size must be chosen on the page. */
  variantCount?: number | null;
  /** Lowest variant price when the variants' prices differ; shown as "From X AZN" instead of the price. */
  fromPrice?: number | null;
}


export default function ProductCard({
  slug, title, price, originalPrice, image, isOnSale, isDealOfDay,
  stock, availableStock, available_quantity, locale, rating, ratingCount, brand, productId, headingLevel = 3, variantCount, fromPrice,
}: Props) {
  const [added, setAdded] = useState(false);
  const [quickViewOpen, setQuickViewOpen] = useState(false);
  // Stays mounted after the first close, so the modal can return focus to its trigger.
  const [quickViewUsed, setQuickViewUsed] = useState(false);
  const quickViewTriggerRef = useRef<HTMLButtonElement>(null);
  const { addItem } = useCart();
  const [, setLocation] = useLocation();
  const { t } = useI18n();
  const productHref = `/${locale}/products/${slug}`;
  const { outOfStock, lowStock, effectiveStock } = resolveProductStock({
    stock,
    availableStock,
    available_quantity,
  });
  const hasValidPrice = typeof price === "number" && Number.isFinite(price) && price > 0;
  const monthlyPrice = formatAmount(price / INSTALLMENT_MONTHS);
  // A "from" price is another variant's: the sale figures belong to the default one, so they are not shown (#785).
  const discount = fromPrice == null && originalPrice && originalPrice > price
    ? Math.round(((originalPrice - price) / originalPrice) * 100)
    : null;

  const handleAddToCart = (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (needsOptionChoice(variantCount)) {
      setLocation(productHref);
      return;
    }
    if (!productId || outOfStock || !hasValidPrice) return;
    if (addItem({ product_id: productId, slug, title, price, ...(onSale ? { original_price: Number(originalPrice) } : {}), image }, 1)) {
      toastCartAdd(t, title);
      setAdded(true);
      setTimeout(() => setAdded(false), 1800);
    }
  };

  const handleQuickView = (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setQuickViewOpen(true);
  };

  const Heading = headingLevel === 2 ? 'h2' : 'h3' as const;

  const onSale = fromPrice == null && originalPrice != null && originalPrice > price;

  return (
    <>
      <Link
        href={productHref}
        className={cn(
          "product-card d-rise group relative flex flex-col gap-3 rounded-xl text-foreground",
          "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-4",
        )}
      >
      <div data-card-photo="" className="relative aspect-[4/5] overflow-hidden rounded-xl bg-muted">
        {image ? (
          <img
            src={getProxyUrl(image, "thumbnail")}
            alt={title}
            className="h-full w-full object-cover motion-safe:transition-transform motion-safe:duration-[400ms] motion-safe:ease-d motion-safe:group-hover:scale-[1.03]"
            loading="lazy"
            onError={(e) => {
              if (e.currentTarget.src !== image) {
                e.currentTarget.src = image;
              }
            }}
          />
        ) : (
          <div className="flex h-full w-full items-center justify-center text-xs text-muted-foreground">
            {t("Aria.noImage")}
          </div>
        )}

        <ProductCardBadges
          discount={discount}
          isOnSale={isOnSale}
          isDealOfDay={isDealOfDay}
          lowStockCount={lowStock ? effectiveStock : null}
          outOfStock={outOfStock}
        />

        {outOfStock && (
          <div className="absolute inset-0 flex items-center justify-center bg-background/60">
            <span className="rounded-full bg-background px-3 py-1.5 text-xs font-medium text-muted-foreground">
              {t("ProductCard.outOfStock")}
            </span>
          </div>
        )}

        <ProductCardActions
          ref={quickViewTriggerRef}
          canAdd={Boolean(productId) && !outOfStock && hasValidPrice}
          added={added}
          chooseOptions={needsOptionChoice(variantCount)}
          onAdd={handleAddToCart}
          onQuickView={handleQuickView}
        />
      </div>

      <div className="flex flex-col gap-1 px-0.5">
        {brand && (
          <p className="truncate text-[13px] text-muted-foreground">{brand}</p>
        )}
        <Heading className="font-medium text-sm line-clamp-2 leading-snug text-foreground md:text-[15px]">
          {title}
        </Heading>

        {rating != null && (
          <div className="flex items-center gap-1 text-[13px] text-muted-foreground">
            <Star size={13} aria-hidden="true" className="fill-foreground text-foreground" />
            <span className="font-medium text-foreground tabular">{rating.toFixed(1)}</span>
            {ratingCount != null && ratingCount > 0 && <span className="tabular">({ratingCount})</span>}
          </div>
        )}

        <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5 tabular">
          <p className={cn("text-[15px] font-semibold md:text-base", onSale ? "text-destructive" : "text-foreground")}>
            <PriceText price={price} fromPrice={fromPrice} />
          </p>
          {onSale && (
            <p className="text-[13px] text-subtle line-through">{formatAzn(originalPrice)}</p>
          )}
        </div>

        {INSTALLMENTS_ENABLED && (
          <p className="text-xs text-muted-foreground">
            {t("ProductCard.installment").replace("{amount}", monthlyPrice).replace("{months}", String(INSTALLMENT_MONTHS))}
          </p>
        )}
      </div>
    </Link>

    {(quickViewOpen || quickViewUsed) && (
      <Suspense fallback={null}>
        <QuickViewModal
          productSlug={slug}
          open={quickViewOpen}
          onClose={() => { setQuickViewOpen(false); setQuickViewUsed(true); }}
          triggerRef={quickViewTriggerRef}
          locale={locale}
          variantCount={variantCount}
          fromPrice={fromPrice}
        />
      </Suspense>
    )}
    </>
  );
}
