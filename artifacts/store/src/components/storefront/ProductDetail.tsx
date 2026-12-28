import { INSTALLMENTS_ENABLED, INSTALLMENT_MONTHS } from "@/lib/features";
import { apiFetch } from "@/lib/api-client";
import { useState, useEffect, useRef, useCallback } from "react";
import { Ruler, Flame, MessageCircle } from "lucide-react";
import { useQuery } from "@tanstack/react-query";
import { useCart } from "@/lib/cart/context";
import { cartItemKey } from "@/lib/cart/validation";
import { useI18n } from "@/lib/i18n/context";
import { formatAmount, formatAzn } from "@/lib/format-money";
import { useSettings } from "@/lib/settings/context";
import { useStorefrontAuth } from "@/lib/auth/storefront-auth";
import { cn, getTranslatedField } from "@/lib/utils";
import { whatsappLink } from "@/lib/whatsapp-link";
import { dButtonVariants } from "@/components/ui/button";
import { toastCartAdd } from "@/hooks/use-toast";
import { WishlistButton } from "./WishlistButton";
import { LoginModal } from "@/components/auth/LoginModal";
import RecentlyViewed from "./RecentlyViewed";
import { ProductGrid } from "./ProductGrid";
import ProductGallery from "./ProductGallery";
import { StarDisplay } from "./product-detail/StarDisplay";
import { PriceRoll } from "./product-detail/PriceRoll";
import { QuantityStepper } from "@/components/ui/quantity-stepper";
import { InfoRows } from "./product-detail/InfoRows";
import { Disclosure } from "./product-detail/Disclosure";
import { ProductReviews } from "./product-detail/ProductReviews";
import { VariantSelector } from "./product-detail/VariantSelector";
import { useProductVariant } from "./product-detail/useProductVariant";
import { filterVariantImages, isBasePriceSelection } from "@/lib/storefront/variants";
import { needsOptionChoice } from "@/lib/storefront/option-choice";
import { AnimatedCartButton } from "./AnimatedCartButton";
import { StickyAddToCartBar } from "./StickyAddToCartBar";
import { SizeGuideOverlay } from "./SizeGuideOverlay";

import { fill } from "@/lib/i18n/fill";
interface Props {
  product: any;
  images: any[];
  translation: { title: string; description: string | null };
  comments: any[];
  locale: string;
  specs?: any[];
  related?: any[];
  availabilityPending?: boolean;
}


export default function ProductDetail({
  product,
  images,
  translation,
  comments: initialComments,
  locale,
  specs,
  related,
  availabilityPending = false,
}: Props) {
  const [qty, setQty] = useState(1);
  const primaryCtaRef = useRef<HTMLDivElement>(null);

  const [showLogin, setShowLogin] = useState(false);
  const [comments, setComments] = useState(initialComments);
  useEffect(() => {
    setComments(initialComments);
  }, [initialComments]);
  const { user } = useStorefrontAuth();
  const { addItem, updateQty, getItemQty } = useCart();
  const { t } = useI18n();
  const { settings } = useSettings();

  // Size Guide state
  const [sizeGuideOpen, setSizeGuideOpen] = useState(false);
  const sizeGuideTriggerRef = useRef<HTMLButtonElement>(null);

  // Determine product's category_id for size guide lookup
  const categoryId = (product.product_categories as any[])?.[0]?.category_id as string | undefined;

  // Pre-fetch size guide data to conditionally render the link (Requirement 7.7)
  const { data: sizeGuide } = useQuery({
    queryKey: ["size-guide-check", categoryId, locale],
    queryFn: () => apiFetch(`/size-guides/${categoryId}?locale=${locale}`).then(r => r.ok ? r.json() : null).catch(() => null),
    enabled: !!categoryId,
  });

  const {
    optionTypes,
    variants,
    hasOptions,
    selectedOptions,
    selectedVariant,
    variantLabel,
    selectOption,
  } = useProductVariant(product, availabilityPending);
  const cartKey = cartItemKey({ product_id: product.id, variant_id: selectedVariant?.id ?? null });
  const cartQty = getItemQty(cartKey);
  const isInCart = cartQty > 0;

  // Initialize qty from cart if already in cart, reset when product/variant changes
  useEffect(() => {
    setQty(cartQty > 0 ? cartQty : 1);
  }, [cartKey, cartQty]);

  const activePrice = selectedVariant ? Number(selectedVariant.price) : Number(product.price);
  const activeSku = selectedVariant?.sku ?? product.sku;
  const hasValidPrice = Number.isFinite(activePrice) && activePrice > 0;
  const comboMissing = hasOptions && !selectedVariant;
  const galleryImages = filterVariantImages(images, selectedVariant?.id);
  const primaryImageUrl = galleryImages[0]?.url ?? images[0]?.url ?? null;

  const handleAddToCart = useCallback(() => {
    if (!hasValidPrice || comboMissing) return;
    if (isInCart) {
      updateQty(cartKey, qty);
      toastCartAdd(t, variantLabel ? `${translation.title} (${variantLabel})` : translation.title);
    } else if (addItem({
      product_id: product.id,
      ...(selectedVariant ? { variant_id: selectedVariant.id } : {}),
      ...(variantLabel ? { variant_label: variantLabel } : {}),
      slug: product.slug,
      title: translation.title,
      price: activePrice,
      image: primaryImageUrl,
    }, qty)) {
      toastCartAdd(t, variantLabel ? `${translation.title} (${variantLabel})` : translation.title);
    }
  }, [hasValidPrice, comboMissing, isInCart, updateQty, cartKey, addItem, product, selectedVariant, variantLabel, translation, activePrice, primaryImageUrl, qty, t]);

  const isUnlimited = selectedVariant
    ? (!selectedVariant.track_stock || selectedVariant.available_quantity === null)
    : (product.available_quantity === null || product.availableStock === null);
  const availableStock = selectedVariant
    ? (selectedVariant.available_quantity ?? 0)
    : (typeof product.available_quantity === "number"
        ? product.available_quantity
        : (typeof product.availableStock === "number" ? product.availableStock : (product.stock ?? 0)));
  const inStock = !comboMissing && (isUnlimited || availableStock > 0);
  const isSoldOut = !availabilityPending && !comboMissing && !inStock;
  const productContext = variantLabel ? `${translation.title} (${variantLabel})` : translation.title;
  const whatsappHref = isSoldOut
    ? whatsappLink(settings.contact?.phone, fill(t("ProductDetail.whatsappPrefill"), { product: productContext }))
    : null;
  const originalPrice = product.original_price;
  // Discounts apply only to the product's own price; a cheaper variant is not a sale.
  const isBasePrice = isBasePriceSelection(selectedVariant, product.price);
  const discount = isBasePrice && originalPrice && originalPrice > activePrice
    ? Math.round(((originalPrice - activePrice) / originalPrice) * 100)
    : null;
  const monthlyPrice = formatAmount(activePrice / INSTALLMENT_MONTHS);

  const ratingsWithVal = comments.filter((c: any) => c.rating != null);
  const avgRating = ratingsWithVal.length > 0
    ? ratingsWithVal.reduce((s: number, c: any) => s + c.rating, 0) / ratingsWithVal.length
    : null;

  const getRelatedTitle = (p: any) =>
    getTranslatedField(p.product_translations, locale, "title", t("StoreBrowse.product.fallbackTitle"));

  const onSale = Boolean(isBasePrice && product.is_on_sale && originalPrice && originalPrice > activePrice);
  const relatedCards = (related ?? []).map((p: any) => ({
    id: p.id,
    slug: p.slug,
    title: getRelatedTitle(p),
    price: p.price,
    original_price: p.original_price,
    image: p.product_images?.[0]?.url ?? null,
    is_on_sale: p.is_on_sale,
    is_deal_of_day: p.is_deal_of_day,
    stock: p.stock,
    availableStock: p.available_quantity,
    available_quantity: p.available_quantity,
    brand: p.brand,
    fromPrice: p.fromPrice,
    variantCount: p.variantCount,
  }));

  return (
    <div className="pt-1 pb-16 md:pt-2 md:pb-20">
      <div className="grid gap-5 md:gap-10 lg:grid-cols-[minmax(0,7fr)_minmax(0,5fr)] lg:items-start lg:gap-14">
        <ProductGallery
          images={galleryImages}
          title={translation.title}
          badge={onSale ? (
            <span className="rounded-md bg-destructive px-2.5 py-1 text-sm font-semibold tabular-nums text-destructive-foreground">
              {discount ? fill(t("StoreBrowse.product.discount"), { percent: discount }) : t("ProductCard.sale")}
            </span>
          ) : undefined}
        />

        {/* Buy box (Product board): sticky beside the gallery on desktop */}
        <div className="d-rise flex min-w-0 flex-col gap-4 md:gap-5 lg:sticky lg:top-24">
          <div className="flex flex-col gap-1.5 md:gap-2">
            {(product.brand || activeSku) && (
              <p className="text-sm text-muted-foreground">
                {[product.brand, activeSku].filter(Boolean).join(" · ")}
              </p>
            )}
            <h1 className="text-[24px] leading-[1.2] font-semibold tracking-[-0.02em] sm:text-[28px] sm:leading-[1.15] md:text-[32px] lg:text-[36px] lg:leading-[1.1] lg:tracking-[-0.03em]">
              {translation.title}
            </h1>
            {avgRating != null && <StarDisplay rating={avgRating} count={ratingsWithVal.length} href="#product-reviews" />}
          </div>

          <div className="flex flex-col gap-1.5">
            <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
              <PriceRoll value={activePrice} className={cn("text-[28px] md:text-[32px]", onSale && "text-destructive")} />
              {onSale && (
                <span className="text-lg font-medium text-muted-foreground tabular-nums line-through">{formatAzn(originalPrice)}</span>
              )}
              {product.is_deal_of_day && (
                <span className="inline-flex items-center gap-1 self-center rounded-full bg-warning/10 px-2.5 py-1 text-xs font-semibold text-warning">
                  <Flame size={13} aria-hidden />
                  {t("ProductDetail.dealOfDay")}
                </span>
              )}
            </div>
            {INSTALLMENTS_ENABLED && (
              <p className="text-sm text-muted-foreground">
                {t("ProductDetail.installment").replace("{amount}", monthlyPrice).replace("{months}", String(INSTALLMENT_MONTHS))}
              </p>
            )}
          </div>

          {hasOptions && (
            <VariantSelector
              optionTypes={optionTypes}
              variants={variants}
              selected={selectedOptions}
              availabilityPending={availabilityPending}
              onSelect={selectOption}
            />
          )}

          <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
            {availabilityPending ? (
              <p className="text-sm font-medium text-muted-foreground" aria-busy="true">
                {t("Common.loading")}
              </p>
            ) : comboMissing ? (
              <p className="text-sm font-medium text-destructive">{t("ProductDetail.variantUnavailable")}</p>
            ) : (
              <div className="flex flex-wrap items-center gap-2">
                {!inStock && (
                  <span className="inline-flex items-center rounded-full bg-destructive/10 px-2.5 py-1 text-xs font-semibold text-destructive">
                    {t("ProductDetail.soldOutBadge")}
                  </span>
                )}
                <p className={cn("text-sm font-medium", !inStock ? "text-destructive" : !isUnlimited && availableStock < 10 ? "text-warning" : "text-success")}>
                  {!inStock
                    ? needsOptionChoice(variants.length)
                      ? t("ProductDetail.variantOutOfStock")
                      : t("StoreBrowse.product.outOfStock")
                    : !isUnlimited && availableStock < 10
                    ? fill(t("StoreBrowse.product.lastFew"), { count: availableStock })
                    : t("StoreBrowse.product.inStock")}
                </p>
              </div>
            )}
            {/* Size Guide link — only renders if size guide data exists (Req 7.1, 7.7) */}
            {!availabilityPending && inStock && sizeGuide && (
              <button
                ref={sizeGuideTriggerRef}
                type="button"
                onClick={() => setSizeGuideOpen(true)}
                className="d-link inline-flex min-h-11 items-center gap-1.5 text-sm font-medium text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded"
              >
                <Ruler size={16} aria-hidden />
                {t("SizeGuide.header")}
              </button>
            )}
          </div>

          {/* Quantity, cart and wishlist */}
          <div className="flex flex-col gap-2.5 sm:flex-row">
            {!availabilityPending && inStock && (
              <QuantityStepper
                value={qty}
                onDecrease={() => setQty(Math.max(1, qty - 1))}
                onIncrease={() => setQty(isUnlimited ? qty + 1 : Math.min(availableStock, qty + 1))}
                canIncrease={isUnlimited || qty < availableStock}
                className="w-full sm:w-[132px]"
              />
            )}
            <div className="flex min-w-0 flex-1 gap-2.5">
              <div ref={primaryCtaRef} className="min-w-0 flex-1">
                <AnimatedCartButton
                  onAdd={handleAddToCart}
                  disabled={availabilityPending || !inStock || !hasValidPrice}
                  label={
                    availabilityPending
                      ? isInCart
                        ? t("ProductDetail.updateCart")
                        : t("ProductDetail.addToCart")
                      : comboMissing
                      ? t("ProductDetail.variantUnavailable")
                      : !inStock
                      ? t("ProductDetail.outOfStock")
                      : isInCart
                      ? t("ProductDetail.updateCart")
                      : t("ProductDetail.addToCart")
                  }
                  successLabel={t("StoreBrowse.product.inCart")}
                  size="lg"
                  className="w-full"
                />
              </div>
              <WishlistButton
                productId={product.id}
                productName={translation.title}
                onAuthRequired={() => setShowLogin(true)}
                className="size-14"
              />
            </div>
          </div>

          {whatsappHref && (
            <a
              href={whatsappHref}
              target="_blank"
              rel="noopener noreferrer"
              className={cn(dButtonVariants({ variant: "outline", size: "lg" }), "w-full")}
            >
              <MessageCircle aria-hidden />
              {t("ProductDetail.whatsappContact")}
            </a>
          )}

          <InfoRows locale={locale} />
        </div>
      </div>

      {/* Description and specs: accordions with animated height */}
      {(translation.description || (specs && specs.length > 0)) && (
        <div className="mt-12 max-w-[760px] border-t border-border md:mt-16">
          {translation.description && (
            <Disclosure title={t("StoreBrowse.product.description")} defaultOpen>
              <p className="max-w-[65ch] text-base leading-[1.65] whitespace-pre-line text-text-2">{translation.description}</p>
            </Disclosure>
          )}
          {specs && specs.length > 0 && (
            <Disclosure title={t("StoreBrowse.product.specs")} defaultOpen={!translation.description}>
              <dl className="flex flex-col">
                {specs.map((spec: any, i: number) => (
                  <div key={spec.id ?? i} className="grid grid-cols-[minmax(0,2fr)_minmax(0,3fr)] gap-4 border-b border-border py-3 text-[15px] last:border-b-0 md:grid-cols-[220px_1fr]">
                    <dt className="text-muted-foreground">{spec.spec_key}</dt>
                    <dd className="tabular-nums">{spec.spec_value}</dd>
                  </div>
                ))}
              </dl>
            </Disclosure>
          )}
        </div>
      )}

      {/* Related products */}
      {relatedCards.length > 0 && (
        <section className="mt-14 flex flex-col gap-5 md:mt-20" aria-labelledby="product-related">
          <h2 id="product-related" className="text-xl font-semibold tracking-tight md:text-2xl">{t("StoreBrowse.product.related")}</h2>
          <ProductGrid products={relatedCards} loading={false} locale={locale} />
        </section>
      )}

      {/* Reviews */}
      <div className="mt-14 border-t border-border pt-10 md:mt-20 md:pt-14">
        <ProductReviews
          productId={product.id}
          comments={comments}
          avgRating={avgRating}
          ratedCount={ratingsWithVal.length}
          userId={user?.id ?? null}
          locale={locale}
          onSignIn={() => setShowLogin(true)}
        />
      </div>

      <RecentlyViewed locale={locale} excludeId={product.id} />

      <LoginModal open={showLogin} onClose={() => setShowLogin(false)} onSuccess={() => {}} />

      {/* Size Guide Overlay */}
      {categoryId && sizeGuide && (
        <SizeGuideOverlay
          categoryId={categoryId}
          open={sizeGuideOpen}
          onClose={() => setSizeGuideOpen(false)}
          triggerRef={sizeGuideTriggerRef}
        />
      )}

      <StickyAddToCartBar
        product={{
          product_id: product.id,
          ...(selectedVariant ? { variant_id: selectedVariant.id } : {}),
          ...(variantLabel ? { variant_label: variantLabel } : {}),
          slug: product.slug,
          title: translation.title,
          price: activePrice,
          original_price: onSale ? Number(originalPrice) : null,
          image: primaryImageUrl,
          stock: availabilityPending ? null : comboMissing ? 0 : isUnlimited ? null : availableStock,
        }}
        disabled={availabilityPending || comboMissing}
        primaryCtaRef={primaryCtaRef}
      />
    </div>
  );
}
