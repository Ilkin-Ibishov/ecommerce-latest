import { useEffect, useState } from "react";
import { Link } from "wouter";
import { Heart, Trash2, ShoppingCart } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { apiUrl } from "@/lib/api";
import { userFetch } from "@/lib/user-fetch";
import { useCart } from "@/lib/cart/context";
import { LoginModal } from "@/components/auth/LoginModal";
import { useI18n } from "@/lib/i18n/context";
import { getTranslatedField } from "@/lib/utils";
import { useDelayedFlag } from "@/lib/hooks/useDelayedFlag";
import { EmptyState, stateActionPrimary } from "@/components/storefront/states/EmptyState";

export default function WishlistPage({ locale }: { locale: string }) {
  const [user, setUser] = useState<any>(null);
  const [items, setItems] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [showLogin, setShowLogin] = useState(false);
  const { addItem } = useCart();
  const supabase = createClient();
  const { t } = useI18n();
  const showSkeleton = useDelayedFlag(loading);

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
    addItem({
      product_id: product.id,
      slug: product.slug,
      title,
      price,
      image: product.product_images?.[0]?.url ?? null,
    });
  };

  if (!user && !loading) {
    return (
      <>
        <EmptyState icon={Heart} as="h1" title={t("Wishlist.title")} message={t("Wishlist.signInPrompt")}>
          <button type="button" onClick={() => setShowLogin(true)} className={stateActionPrimary}>
            {t("Wishlist.signInButton")}
          </button>
        </EmptyState>
        <LoginModal open={showLogin} onClose={() => setShowLogin(false)} onSuccess={() => {}} />
      </>
    );
  }

  return (
    <div className="mx-auto w-full max-w-[1180px] px-4 pb-16 pt-6 sm:px-6 sm:pt-10">
      <h1 className="d-fade flex items-baseline gap-2 text-[26px] font-bold tracking-tight text-ink sm:text-[32px]">
        {t("Wishlist.title")}
        {items.length > 0 && <span className="tabular text-base font-normal text-muted-foreground">{items.length} {t("Wishlist.items")}</span>}
      </h1>

      {loading ? (
        <div role="status" aria-label={t("Wishlist.loading")} className="mt-6 sm:mt-8">
          {showSkeleton && (
            <div className="grid grid-cols-2 gap-x-3 gap-y-8 sm:grid-cols-3 sm:gap-x-5 lg:grid-cols-4" aria-hidden="true">
              {[0, 1, 2, 3].map((n) => (
                <div key={n} className="space-y-3">
                  <div className="d-skeleton aspect-[4/5] rounded-xl" />
                  <div className="d-skeleton h-4 w-4/5 rounded-md" />
                  <div className="d-skeleton h-4 w-1/3 rounded-md" />
                </div>
              ))}
            </div>
          )}
        </div>
      ) : items.length === 0 ? (
        <EmptyState icon={Heart} title={t("Wishlist.emptyWishlist")} message={t("StoreBuy.account.wishlistEmptyHint")} className="mt-6 max-w-none rounded-2xl bg-muted sm:mt-8">
          <Link href={`/${locale}/products`} className={stateActionPrimary}>{t("Wishlist.browseProducts")}</Link>
        </EmptyState>
      ) : (
        <ul className="mt-6 grid grid-cols-2 gap-x-3 gap-y-8 sm:mt-8 sm:grid-cols-3 sm:gap-x-5 lg:grid-cols-4">
          {items.map((item: any, index: number) => {
            const product = item.products;
            if (!product) return null;
            const title = getTranslatedField(product.product_translations, locale, "title", "Product");
            const img = product.product_images?.[0]?.url ?? null;
            return (
              <li key={item.id} className="d-rise group relative flex flex-col" style={{ ["--i" as string]: Math.min(index, 8) }}>
                <Link href={`/${locale}/products/${product.slug}`} className="block overflow-hidden rounded-xl bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                  <div className="aspect-[4/5]">
                    {img ? (
                      <img src={img} alt={title} loading="lazy" className="h-full w-full object-cover transition-transform duration-500 ease-d group-hover:scale-[1.03] motion-reduce:transition-none" />
                    ) : (
                      <div className="flex h-full w-full items-center justify-center text-xs text-subtle">{t("StoreBuy.states.noImage")}</div>
                    )}
                  </div>
                </Link>
                <button type="button" onClick={() => removeItem(item.product_id)} aria-label={t("Aria.removeItem")}
                  className="d-press absolute right-2 top-2 flex size-11 items-center justify-center rounded-full bg-background/90 text-ink shadow-sm backdrop-blur transition-colors hover:text-destructive focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:size-9">
                  <Trash2 size={16} aria-hidden="true" />
                </button>
                <div className="mt-3 flex flex-1 flex-col gap-1">
                  <Link href={`/${locale}/products/${product.slug}`} className="d-link self-start rounded-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                    <h2 className="font-medium line-clamp-2 text-[15px] leading-snug text-ink">{title}</h2>
                  </Link>
                  <p className="tabular text-[15px] font-bold text-ink">{Number(product.price).toFixed(2)} AZN</p>
                  <button type="button" onClick={() => addToCart(item)}
                    className="d-press mt-auto flex h-11 w-full items-center justify-center gap-2 rounded-[10px] border border-input bg-background text-sm font-semibold text-ink transition-colors hover:border-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:h-10">
                    <ShoppingCart size={16} aria-hidden="true" /> {t("Wishlist.add")}
                  </button>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
