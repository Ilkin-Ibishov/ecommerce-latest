import { INSTALLMENTS_ENABLED, INSTALLMENT_MONTHS } from "@/lib/features";
import { useState, useRef } from "react";
import { Link } from "wouter";
import { ShoppingCart, Check, Star, Eye } from "lucide-react";
import { useCart } from "@/lib/cart/context";
import { useI18n } from "@/lib/i18n/context";
import { getProxyUrl } from "@/lib/image-proxy";
import { toastCartAdd } from "@/hooks/use-toast";
import { resolveProductStock } from "@/lib/stock-decision";
import { QuickViewModal } from "./QuickViewModal";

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
}


function StarRow({ rating }: { rating: number }) {
  return (
    <div className="flex items-center gap-0.5">
      {[1, 2, 3, 4, 5].map((s) => (
        <Star
          key={s}
          size={11}
          className={s <= Math.round(rating) ? "fill-yellow-400 text-yellow-400" : "fill-muted text-muted"}
        />
      ))}
    </div>
  );
}

export default function ProductCard({
  slug, title, price, originalPrice, image, isOnSale, isDealOfDay,
  stock, availableStock, available_quantity, locale, rating, ratingCount, brand, productId, headingLevel = 3,
}: Props) {
  const [added, setAdded] = useState(false);
  const [quickViewOpen, setQuickViewOpen] = useState(false);
  const quickViewTriggerRef = useRef<HTMLButtonElement>(null);
  const { addItem } = useCart();
  const { t } = useI18n();
  const { isUnlimited, outOfStock, lowStock, effectiveStock } = resolveProductStock({
    stock,
    availableStock,
    available_quantity,
  });
  const hasValidPrice = typeof price === "number" && Number.isFinite(price) && price > 0;
  const monthlyPrice = (price / INSTALLMENT_MONTHS).toFixed(2);
  const discount = originalPrice && originalPrice > price
    ? Math.round(((originalPrice - price) / originalPrice) * 100)
    : null;

  const handleAddToCart = (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (!productId || outOfStock || !hasValidPrice) return;
    if (addItem({ product_id: productId, slug, title, price, image }, 1)) {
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

  return (
    <>
      <Link
        href={`/${locale}/products/${slug}`}
        className="product-card group block rounded-xl border border-border bg-card overflow-hidden relative"
      >
      <div className="relative aspect-square bg-muted overflow-hidden">
        {image ? (
          <img
            src={getProxyUrl(image, "thumbnail")}
            alt={title}
            className="product-card-img object-cover w-full h-full group-hover:scale-105 transition-transform duration-300"
            loading="lazy"
            onError={(e) => {
              if (e.currentTarget.src !== image) {
                e.currentTarget.src = image;
              }
            }}
          />
        ) : (
          <div className="w-full h-full flex items-center justify-center text-muted-foreground text-xs">
            {t("Aria.noImage")}
          </div>
        )}

        {/* Badges */}
        <div className="absolute top-2 left-2 flex flex-col gap-1">
          {discount && !outOfStock && (
            <span className="bg-red-600 text-white text-[10px] font-bold px-2 py-0.5 rounded-full shadow-sm">
              -{discount}%
            </span>
          )}
          {isOnSale && !discount && !outOfStock && (
            <span className="bg-red-600 text-white text-[10px] font-bold px-2 py-0.5 rounded-full shadow-sm">
              {t("ProductCard.sale")}
            </span>
          )}
          {isDealOfDay && !isOnSale && !outOfStock && (
            <span className="bg-orange-500 text-white text-[10px] font-bold px-2 py-0.5 rounded-full shadow-sm">
              🔥
            </span>
          )}
        </div>

        {/* Quick add button */}
        {productId && !outOfStock && hasValidPrice && (
          <button
            onClick={handleAddToCart}
            className={`absolute bottom-2 right-2 w-11 h-11 md:w-9 md:h-9 rounded-full flex items-center justify-center shadow-md transition-all duration-200
              md:opacity-0 md:group-hover:opacity-100 md:translate-y-1 md:group-hover:translate-y-0 focus-visible:opacity-100
              ${added ? "bg-green-500 text-white scale-110" : "bg-primary text-primary-foreground hover:bg-primary/90"}`}
            aria-label={t("ProductCard.addToCart")}
          >
            {added ? <Check size={14} strokeWidth={3} /> : <ShoppingCart size={14} />}
          </button>
        )}

        {/* Quick View button */}
        <button
          ref={quickViewTriggerRef}
          onClick={handleQuickView}
          className="absolute bottom-2 left-2 flex items-center justify-center rounded-full shadow-md transition-all duration-200 bg-background/90 text-foreground hover:bg-background
            w-11 h-11 md:w-9 md:h-9 md:opacity-0 md:group-hover:opacity-100 md:translate-y-1 md:group-hover:translate-y-0"
          aria-label={t("QuickView.button")}
        >
          <Eye size={14} />
        </button>

        {outOfStock && (
          <div className="absolute inset-0 bg-background/70 backdrop-blur-[1px] flex items-center justify-center">
            <span className="text-xs font-medium text-muted-foreground bg-background/90 px-3 py-1.5 rounded-full">
              {t("ProductCard.outOfStock")}
            </span>
          </div>
        )}
      </div>

      <div className="p-3 space-y-1">
        {brand && (
          <p className="text-[10px] font-medium text-muted-foreground uppercase tracking-wide">{brand}</p>
        )}
        <Heading className="font-medium text-sm line-clamp-2 group-hover:text-brand transition-colors duration-200 leading-snug">
          {title}
        </Heading>

        {/* Rating */}
        {rating != null && (
          <div className="flex items-center gap-1">
            <StarRow rating={rating} />
            {ratingCount != null && ratingCount > 0 && (
              <span className="text-[10px] text-muted-foreground">({ratingCount})</span>
            )}
          </div>
        )}

        {/* Price row */}
        <div className="flex items-baseline gap-1.5 flex-wrap">
          <p className="font-bold text-foreground tabular text-[15px]">{Number(price).toFixed(2)} AZN</p>
          {originalPrice && originalPrice > price && (
            <p className="text-xs text-muted-foreground line-through">{Number(originalPrice).toFixed(2)} AZN</p>
          )}
        </div>

        {INSTALLMENTS_ENABLED && (
          <p className="text-[10px] text-muted-foreground">
            {t("ProductCard.installment").replace("{amount}", monthlyPrice).replace("{months}", String(INSTALLMENT_MONTHS))}
          </p>
        )}

        {lowStock && (
          <p className="text-[10px] text-orange-500">{t("ProductCard.onlyLeft").replace("{count}", String(effectiveStock))}</p>
        )}
      </div>
    </Link>

    <QuickViewModal
      productSlug={slug}
      open={quickViewOpen}
      onClose={() => setQuickViewOpen(false)}
      triggerRef={quickViewTriggerRef}
      locale={locale}
    />
    </>
  );
}
