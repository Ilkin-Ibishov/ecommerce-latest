import { usePageTitle } from "@/lib/usePageTitle";
import { useEffect, useRef, useState, type CSSProperties } from "react";
import { Link, useLocation } from "wouter";
import { X, Check } from "lucide-react";
import { useStorefrontAuth } from "@/lib/auth/storefront-auth";
import { createClient } from "@/lib/supabase/client";
import { apiUrl } from "@/lib/api";
import { userFetch } from "@/lib/user-fetch";
import { useCart } from "@/lib/cart/context";
import { formatAzn } from "@/lib/format-money";
import { LoginModal } from "@/components/auth/LoginModal";
import { useI18n } from "@/lib/i18n/context";
import { getProxyUrl } from "@/lib/image-proxy";
import { resolveProductStock } from "@/lib/stock-decision";
import { fetchListingSummary, selectProductsMetaByIds } from "@/lib/queries/storefront-reads";
import { cn, getTranslatedField } from "@/lib/utils";
import { useDelayedFlag } from "@/lib/hooks/useDelayedFlag";
import { EmptyState } from "@/components/ui/empty-state";
import { gridColumns } from "@/components/storefront/ProductGrid";
import { ProductSkeletonGrid } from "@/components/storefront/ProductSkeleton";

import { dButtonVariants } from "@/components/ui/button";
import { D_CONTAINER } from "@/lib/design/d-classes";
import { fill } from "@/lib/i18n/fill";
import { PriceText } from "@/components/storefront/product-card/PriceText";
import { needsOptionChoice, type ListingSummary } from "@/lib/storefront/option-choice";

export default function WishlistPage({ locale }: { locale: string }) {
  const { user, authKnown } = useStorefrontAuth();
  const [items, setItems] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [showLogin, setShowLogin] = useState(false);
  const { addItem } = useCart();
  const [, setLocation] = useLocation();
  const supabase = createClient();
  const { t } = useI18n();
  usePageTitle(locale, t("Wishlist.title"), true);
  const [addedId, setAddedId] = useState<string | null>(null);
  const addedTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const showSkeleton = useDelayedFlag(loading);
  useEffect(() => () => { if (addedTimer.current) clearTimeout(addedTimer.current); }, []);

  useEffect(() => {
    if (!authKnown) return;
    if (user) void loadWishlist(user);
    else { setItems([]); setLoading(false); }
  }, [authKnown, user?.id]);

  const loadWishlist = async (_u: any) => {
    setLoading(true);
    try {
      const res = await userFetch(apiUrl("/wishlist"));
      if (res.ok) {
        const raw: any[] = await res.json();
        const productIds = raw.map((i) => i.product_id).filter(Boolean);
        const metaMap = new Map<string, { original_price?: number | null; is_on_sale?: boolean; stock?: number | null }>();
        let availSummary = new Map<string, ListingSummary>();
        if (productIds.length > 0) {
          try {
            const [metaRes, summary] = await Promise.all([
              selectProductsMetaByIds(supabase, productIds),
              fetchListingSummary(supabase, productIds),
            ]);
            for (const row of metaRes.data ?? []) {
              metaMap.set(row.id, row);
            }
            availSummary = summary;
          } catch {
            // Non-blocking: fall back to wishlist payload fields
          }
        }
        setItems(
          raw.map((item) => {
            if (!item.products) return item;
            const meta = metaMap.get(item.product_id);
            const stock = item.products.stock !== undefined ? item.products.stock : meta?.stock;
            const sum = availSummary.get(item.product_id);
            const avail = sum ? sum.available : stock;
            return {
              ...item,
              products: {
                ...item.products,
                original_price: item.products.original_price !== undefined ? item.products.original_price : (meta?.original_price ?? null),
                is_on_sale: item.products.is_on_sale !== undefined ? item.products.is_on_sale : (meta?.is_on_sale ?? false),
                stock: avail,
                availableStock: avail,
                available_quantity: avail,
                variantCount: sum?.variantCount ?? 0,
                fromPrice: sum?.fromPrice,
              },
            };
          }),
        );
      }
    } catch {}
    setLoading(false);
  };

  const removeItem = async (productId: string) => {
    await userFetch(apiUrl(`/wishlist/${productId}`), { method: "DELETE" });
    setItems((prev) => prev.filter((i) => i.product_id !== productId));
  };

  const addToCart = (item: any) => {
    const product = item.products;
    if (!product || (product.status ?? "active") !== "active") return;
    if (needsOptionChoice(product.variantCount)) {
      setLocation(`/${locale}/products/${product.slug}`);
      return;
    }
    const hasStockInfo =
      product.stock !== undefined ||
      product.availableStock !== undefined ||
      product.available_quantity !== undefined;
    if (hasStockInfo && resolveProductStock(product).outOfStock) return;
    const price = Number(product.price);
    if (!Number.isFinite(price) || price <= 0) return;
    const sortedImgs = [...(product.product_images ?? [])].sort((a: any, b: any) => (a.sort_order ?? 0) - (b.sort_order ?? 0));
    const title = getTranslatedField(product.product_translations, locale, "title", "Product");
    const originalPrice = product.original_price != null ? Number(product.original_price) : null;
    const onSale = product.fromPrice == null && originalPrice != null && originalPrice > price;
    const added = addItem({
      product_id: product.id,
      slug: product.slug,
      title,
      price,
      ...(onSale ? { original_price: originalPrice } : {}),
      image: sortedImgs[0]?.url ?? null,
    });
    if (added) {
      setAddedId(item.id);
      if (addedTimer.current) clearTimeout(addedTimer.current);
      addedTimer.current = setTimeout(() => setAddedId(null), 1800);
    }
  };

  if (!user && !loading) {
    return (
      <div className={cn(D_CONTAINER, "py-12 md:py-20")}>
        <h1 className="sr-only">{t("Wishlist.title")}</h1>
        <EmptyState variant="muted" title={t("Wishlist.title")} message={t("Wishlist.signInPrompt")} className="mx-auto max-w-[640px]">
          <button onClick={() => setShowLogin(true)} className={dButtonVariants({ size: "touch" })}>
            {t("Wishlist.signInButton")}
          </button>
        </EmptyState>
        <LoginModal open={showLogin} onClose={() => setShowLogin(false)} onSuccess={() => {}} />
      </div>
    );
  }

  return (
    <div className={cn(D_CONTAINER, "pt-6 pb-20 md:pt-8 lg:pt-10")}>
      <header className="mb-6 flex flex-col gap-1 md:mb-8">
        <h1 className="d-rise text-[28px] font-semibold leading-[1.1] tracking-[-0.03em] md:text-[36px] lg:text-[44px]">{t("Wishlist.title")}</h1>
        <p className="min-h-5 text-sm text-muted-foreground tabular-nums">
          {!loading && items.length > 0 ? fill(t("StoreBrowse.listing.count"), { count: items.length }) : ""}
        </p>
      </header>

      {loading ? (
        showSkeleton ? <ProductSkeletonGrid count={4} className={gridColumns()} /> : <div className="min-h-[40vh]" />
      ) : items.length === 0 ? (
        <EmptyState variant="muted" title={t("StoreBrowse.wishlist.emptyTitle")} message={t("StoreBrowse.wishlist.emptyBody")}>
          <Link href={`/${locale}/products`} className={dButtonVariants({ variant: "outline", size: "touch" })}>{t("Wishlist.browseProducts")}</Link>
        </EmptyState>
      ) : (
        <ul className={gridColumns()}>
          {items.map((item: any, i: number) => {
            const product = item.products;
            if (!product) return null;
            const title = getTranslatedField(product.product_translations, locale, "title", "Product");
            const sortedImgs = [...(product.product_images ?? [])].sort((a: any, b: any) => (a.sort_order ?? 0) - (b.sort_order ?? 0));
            const img = sortedImgs[0]?.url ?? null;
            const href = `/${locale}/products/${product.slug}`;
            const added = addedId === item.id;
            const price = Number(product.price);
            const hasValidPrice = Number.isFinite(price) && price > 0;
            const originalPrice = product.original_price != null ? Number(product.original_price) : null;
            const onSale = product.fromPrice == null && originalPrice != null && originalPrice > price;
            const hasStockInfo =
              product.stock !== undefined ||
              product.availableStock !== undefined ||
              product.available_quantity !== undefined;
            const { outOfStock } = hasStockInfo ? resolveProductStock(product) : { outOfStock: false };
            // #658: a hidden or archived product stays in the list, marked as no longer on sale and not addable to the cart.
            const offSale = (product.status ?? "active") !== "active";
            return (
              <li key={item.id} className="group d-rise flex min-w-0 flex-col gap-3" style={{ "--i": Math.min(i, 11) } as CSSProperties}>
                <div className="relative aspect-[4/5] overflow-hidden rounded-xl bg-muted">
                  <Link href={href} tabIndex={-1} aria-hidden className="block h-full w-full">
                    {img ? (
                      <img
                        src={getProxyUrl(img, "thumbnail")}
                        alt=""
                        loading={i < 4 ? "eager" : "lazy"}
                        onError={(e) => {
                          if (e.currentTarget.src !== img) {
                            e.currentTarget.src = img;
                          }
                        }}
                        className="h-full w-full object-cover transition-transform duration-[400ms] ease-(--ease-d) group-hover:scale-[1.03] motion-reduce:transition-none"
                      />
                    ) : (
                      <span className="flex h-full w-full items-center justify-center text-xs text-muted-foreground">{t("StoreBrowse.wishlist.noImage")}</span>
                    )}
                  </Link>
                  <button
                    type="button"
                    onClick={() => removeItem(item.product_id)}
                    aria-label={`${t("StoreBrowse.wishlist.remove")}: ${title}`}
                    className="d-press absolute top-2 right-2 flex size-10 items-center justify-center rounded-full bg-background/95 text-foreground hover:text-destructive focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    <X size={18} />
                  </button>
                </div>
                <div className="flex flex-col gap-1">
                  <Link href={href} className="focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-sm">
                    <h2 className="font-medium text-[15px] leading-snug line-clamp-2"><span className="d-link">{title}</span></h2>
                  </Link>
                  <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5 tabular-nums">
                    <p className={cn("text-base font-semibold", onSale ? "text-destructive" : "text-foreground")}>
                      <PriceText price={price} fromPrice={product.fromPrice} />
                    </p>
                    {onSale && (
                      <p className="text-[13px] text-muted-foreground line-through">
                        {formatAzn(originalPrice)}
                      </p>
                    )}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => addToCart(item)}
                  disabled={offSale || outOfStock || !hasValidPrice}
                  className={cn(
                    dButtonVariants({ variant: offSale || outOfStock ? "outline" : "default", size: "touch" }),
                    "mt-auto h-11 w-full px-3 text-sm",
                    added && "bg-success text-white hover:bg-success",
                  )}
                >
                  {offSale ? (
                    t("StoreBrowse.wishlist.noLongerSold")
                  ) : outOfStock ? (
                    t("ProductCard.outOfStock")
                  ) : added ? (
                    <>
                      <Check size={16} aria-hidden className="d-pop" />
                      {t("StoreBrowse.product.inCart")}
                    </>
                  ) : (
                    t("StoreBrowse.wishlist.addToCart")
                  )}
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
