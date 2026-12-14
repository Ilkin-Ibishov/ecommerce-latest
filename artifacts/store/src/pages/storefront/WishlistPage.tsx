import { useEffect, useRef, useState, type CSSProperties } from "react";
import { Link } from "wouter";
import { X, Check } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { apiUrl } from "@/lib/api";
import { userFetch } from "@/lib/user-fetch";
import { useCart } from "@/lib/cart/context";
import { LoginModal } from "@/components/auth/LoginModal";
import { useI18n } from "@/lib/i18n/context";
import { cn, getTranslatedField } from "@/lib/utils";
import { useDelayedFlag } from "@/lib/hooks/useDelayedFlag";
import { EmptyState } from "@/components/ui/empty-state";
import { gridColumns } from "@/components/storefront/ProductGrid";
import { ProductSkeletonGrid } from "@/components/storefront/ProductSkeleton";

import { dButtonVariants } from "@/components/ui/button";
import { D_CONTAINER } from "@/lib/design/d-classes";
import { fill } from "@/lib/i18n/fill";
export default function WishlistPage({ locale }: { locale: string }) {
  const [user, setUser] = useState<any>(null);
  const [items, setItems] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [showLogin, setShowLogin] = useState(false);
  const { addItem } = useCart();
  const supabase = createClient();
  const { t } = useI18n();
  const [addedId, setAddedId] = useState<string | null>(null);
  const addedTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const showSkeleton = useDelayedFlag(loading);
  useEffect(() => () => { if (addedTimer.current) clearTimeout(addedTimer.current); }, []);

  useEffect(() => {
    supabase.auth.getUser().then(({ data }: any) => {
      setUser(data.user ?? null);
      if (!data.user) { setLoading(false); return; }
      loadWishlist(data.user);
    });
    const { data: { subscription } } = supabase.auth.onAuthStateChange((_: any, session: any) => {
      setUser(session?.user ?? null);
      if (session?.user) loadWishlist(session.user);
      else { setItems([]); setLoading(false); }
    });
    return () => subscription.unsubscribe();
  }, []);

  const loadWishlist = async (_u: any) => {
    setLoading(true);
    try {
      const res = await userFetch(apiUrl("/wishlist"));
      if (res.ok) setItems(await res.json());
    } catch {}
    setLoading(false);
  };

  const removeItem = async (productId: string) => {
    await userFetch(apiUrl(`/wishlist/${productId}`), { method: "DELETE" });
    setItems((prev) => prev.filter((i) => i.product_id !== productId));
  };

  const addToCart = (item: any) => {
    const product = item.products;
    if (!product) return;
    const price = Number(product.price);
    if (!Number.isFinite(price) || price <= 0) return;
    const title = getTranslatedField(product.product_translations, locale, "title", "Product");
    const added = addItem({
      product_id: product.id,
      slug: product.slug,
      title,
      price,
      image: product.product_images?.[0]?.url ?? null,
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
          {!loading && items.length > 0 ? fill(t("StoreBrowse.wishlist.count"), { count: items.length }) : ""}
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
            const img = product.product_images?.[0]?.url ?? null;
            const href = `/${locale}/products/${product.slug}`;
            const added = addedId === item.id;
            return (
              <li key={item.id} className="group d-rise flex min-w-0 flex-col gap-3" style={{ "--i": Math.min(i, 11) } as CSSProperties}>
                <div className="relative aspect-[4/5] overflow-hidden rounded-xl bg-muted">
                  <Link href={href} tabIndex={-1} aria-hidden className="block h-full w-full">
                    {img ? (
                      <img src={img} alt="" loading={i < 4 ? "eager" : "lazy"}
                        className="h-full w-full object-cover transition-transform duration-[400ms] ease-(--ease-d) group-hover:scale-[1.03] motion-reduce:transition-none" />
                    ) : (
                      <span className="flex h-full w-full items-center justify-center text-xs text-muted-foreground">{t("StoreBrowse.wishlist.noImage")}</span>
                    )}
                  </Link>
                  <button
                    type="button"
                    onClick={() => removeItem(item.product_id)}
                    aria-label={`${t("StoreBrowse.wishlist.remove")}: ${title}`}
                    className="d-press absolute top-2 right-2 flex size-10 items-center justify-center rounded-full bg-background/95 text-foreground shadow-md hover:text-destructive focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    <X size={18} />
                  </button>
                </div>
                <div className="flex flex-col gap-1">
                  <Link href={href} className="focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-sm">
                    <h2 className="font-medium text-[15px] leading-snug line-clamp-2"><span className="d-link">{title}</span></h2>
                  </Link>
                  <p className="text-base font-semibold tabular-nums">{Number(product.price).toFixed(2)} AZN</p>
                </div>
                <button
                  type="button"
                  onClick={() => addToCart(item)}
                  className={cn(dButtonVariants({ size: "touch" }), "mt-auto h-11 w-full px-3 text-sm", added && "bg-success text-white hover:bg-success")}
                >
                  {added ? <><Check size={16} aria-hidden className="d-pop" />{t("StoreBrowse.product.inCart")}</> : t("StoreBrowse.wishlist.addToCart")}
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
