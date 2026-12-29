import { couponItems, PROMO_STORAGE_KEY } from "@/lib/cart/coupon-items";
import { useCouponRecheck } from "@/lib/cart/use-coupon-recheck";
import { apiFetch } from "@/lib/api-client";
import { couponErrorText } from "@/lib/checkout-errors";
import { useEffect, useId, useRef, useState } from "react";
import { Link } from "wouter";
import { X, ShoppingBag, Truck, ArrowRight } from "lucide-react";
import { useCart } from "@/lib/cart/context";
import { cartItemKey } from "@/lib/cart/validation";
import { useI18n } from "@/lib/i18n/context";
import { formatAzn } from "@/lib/format-money";
import { useSettings } from "@/lib/settings/context";
import { cn } from "@/lib/utils";
import { CartLine } from "./cart/CartLine";
import { CartPromo, type AppliedPromo } from "./cart/CartPromo";
import { FreeDeliveryBar } from "./cart/FreeDeliveryBar";
import { EmptyState } from "@/components/ui/empty-state";

import { dButtonVariants } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";

interface CartDrawerProps {
  open: boolean;
  onClose: () => void;
  locale: string;
}

export default function CartDrawer({ open, onClose, locale }: CartDrawerProps) {
  const { items, subtotal, updateQty, removeItem, itemCount } = useCart();
  const { t } = useI18n();
  const drawerRef = useRef<HTMLElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const titleId = useId();

  const [promoOpen, setPromoOpen] = useState(false);
  const [promoCode, setPromoCode] = useState("");
  const [promoLoading, setPromoLoading] = useState(false);
  const [promoError, setPromoError] = useState("");
  const [promo, setPromo] = useState<AppliedPromo | null>(null);

  useEffect(() => {
    try {
      const saved = localStorage.getItem(PROMO_STORAGE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved);
        setPromo(parsed);
        setPromoCode(parsed.code);
        setPromoOpen(true);
      }
    } catch { /* ignore */ }
  }, []);

  useEffect(() => {
    const handler = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, [onClose]);

  useEffect(() => {
    document.body.style.overflow = open ? "hidden" : "";
    return () => { document.body.style.overflow = ""; };
  }, [open]);

  // Move focus into the sheet when it opens and give it back to the opener when it closes.
  useEffect(() => {
    if (!open) return;
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const id = window.setTimeout(() => closeRef.current?.focus({ preventScroll: true }), 50);
    return () => { window.clearTimeout(id); opener?.focus({ preventScroll: true }); };
  }, [open]);

  const { settings } = useSettings();
  const threshold =
    settings.delivery_fee_azn !== null && settings.free_delivery_threshold_azn !== null
      ? Number(settings.free_delivery_threshold_azn)
      : null;
  const hasThreshold = threshold !== null && threshold > 0;
  const freeDelivery = hasThreshold ? subtotal >= threshold : false;
  // #776: the discount shows only once it was checked for this exact cart; a change re-checks it, a refusal clears it.
  const promoCheck = useCouponRecheck({
    code: promo?.code ?? "", applied: Boolean(promo), subtotal, items,
    onFresh: (data) => {
      if (!promo) return;
      const applied = { code: promo.code, discount_amount: data.discount_amount, description: data.description };
      setPromo(applied);
      localStorage.setItem(PROMO_STORAGE_KEY, JSON.stringify(applied));
    },
    onRefused: (data) => {
      setPromo(null);
      localStorage.removeItem(PROMO_STORAGE_KEY);
      setPromoError(couponErrorText(t, data, "CartDrawer.invalidPromo"));
    },
  });
  const discountAmount = promoCheck.fresh ? (promo?.discount_amount ?? 0) : 0;
  const saleSavings = items.reduce(
    (sum, i) => (i.original_price != null && i.original_price > i.price ? sum + (i.original_price - i.price) * i.quantity : sum),
    0,
  );
  const total = Math.max(0, subtotal - discountAmount);

  const applyPromo = async () => {
    if (!promoCode.trim()) return;
    setPromoError(""); setPromoLoading(true);
    try {
      const res = await apiFetch("/coupons/validate", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code: promoCode.trim(), subtotal, items: couponItems(items) }),
      });
      const data = await res.json();
      if (!res.ok) {
        setPromoError(couponErrorText(t, data, "CartDrawer.invalidPromo"));
        setPromo(null);
        localStorage.removeItem(PROMO_STORAGE_KEY);
      } else {
        const applied = { code: promoCode.trim(), discount_amount: data.discount_amount, description: data.description };
        setPromo(applied);
        promoCheck.markChecked();
        localStorage.setItem(PROMO_STORAGE_KEY, JSON.stringify(applied));
        setPromoError("");
      }
    } catch { setPromoError(t("CartDrawer.promoCheckFailed")); }
    finally { setPromoLoading(false); }
  };

  const clearPromo = () => {
    setPromo(null);
    setPromoCode("");
    setPromoError("");
    localStorage.removeItem(PROMO_STORAGE_KEY);
  };

  const checkoutHref = `/${locale}/checkout${promo ? `?promo=${encodeURIComponent(promo.code)}` : ""}`;

  return (
    <>
      <div
        aria-hidden="true"
        onClick={onClose}
        className={cn(
          "fixed inset-0 z-[55] bg-ink/50 transition-opacity duration-[220ms] ease-d motion-reduce:transition-none",
          open ? "opacity-100" : "pointer-events-none opacity-0",
        )}
      />
      <aside
        ref={drawerRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        inert={!open}
        className={cn(
          "fixed inset-y-0 right-0 z-[60] flex h-dvh w-full flex-col bg-background shadow-xl sm:max-w-[440px] sm:rounded-l-2xl",
          "transition-[transform,visibility] duration-300 ease-d motion-reduce:transition-none",
          open ? "visible translate-x-0" : "invisible translate-x-full",
        )}
      >
        <header className="flex items-center justify-between border-b border-border px-5 py-3">
          <h2 id={titleId} className="flex items-baseline gap-2 text-lg font-bold text-ink">
            {t("CartDrawer.cart")}
            {itemCount > 0 && (
              <span key={itemCount} className="d-pop tabular inline-flex min-w-6 items-center justify-center rounded-full bg-primary px-1.5 text-xs font-semibold leading-6 text-primary-foreground">
                {itemCount}
              </span>
            )}
          </h2>
          <button
            ref={closeRef}
            type="button"
            onClick={onClose}
            className="-mr-2 flex size-11 items-center justify-center rounded-[10px] text-ink transition-colors duration-[120ms] hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            aria-label={t("Aria.closeCart")}
          >
            <X size={20} aria-hidden="true" />
          </button>
        </header>

        {items.length > 0 && hasThreshold && threshold !== null && (
          <FreeDeliveryBar amount={subtotal} threshold={threshold} className="mx-5 mt-4" />
        )}

        <div className="flex-1 overflow-y-auto overscroll-contain px-5">
          {items.length === 0 ? (
            <div className="flex h-full items-center">
              <EmptyState
                variant="panel"
                icon={ShoppingBag}
                title={t("CartDrawer.emptyCart")}
                message={t("StoreBuy.cart.emptyHint")}
              >
                <button type="button" onClick={onClose} className={dButtonVariants({ size: "touch", className: "w-full px-6 sm:w-auto" })}>
                  {t("CartDrawer.continueShopping")}
                </button>
              </EmptyState>
            </div>
          ) : (
            <ul className="flex flex-col pt-1" aria-label={t("CartDrawer.cart")}>
              {items.map((item, i) => (
                <CartLine
                  key={cartItemKey(item)}
                  item={item}
                  locale={locale}
                  index={i}
                  onNavigate={onClose}
                  onQty={updateQty}
                  onRemove={removeItem}
                />
              ))}
            </ul>
          )}
        </div>

        {items.length > 0 && (
          <footer className="border-t border-border pb-[max(1.25rem,env(safe-area-inset-bottom))]">
            <CartPromo
              open={promoOpen}
              onToggle={() => setPromoOpen((v) => !v)}
              code={promoCode}
              onCodeChange={(c) => { setPromoCode(c); setPromoError(""); }}
              promo={promo}
              error={promoError}
              loading={promoLoading}
              onApply={applyPromo}
              onClear={clearPromo}
            />

            <div className="space-y-3 px-5 pt-2">
              {(saleSavings > 0 || (promo && promoCheck.fresh)) && (
                <div className="space-y-1.5 text-sm tabular">
                  {saleSavings > 0 && (
                    <div className="flex justify-between font-medium text-success">
                      <span>{t("CartDrawer.savings")}</span>
                      <span>-{formatAzn(saleSavings)}</span>
                    </div>
                  )}
                  {promo && promoCheck.fresh && (
                    <>
                      <div className="flex justify-between text-muted-foreground">
                        <span>{t("CartDrawer.subtotal")}</span>
                        <span>{formatAzn(subtotal)}</span>
                      </div>
                      <div className="flex justify-between font-medium text-success">
                        <span>{t("CartDrawer.discount")} ({promo.code})</span>
                        <span>-{formatAzn(discountAmount)}</span>
                      </div>
                    </>
                  )}
                </div>
              )}
              <div className="flex items-baseline justify-between">
                <span className="text-[15px] font-semibold text-ink">{t("CartDrawer.total")}</span>
                <span className="tabular text-[22px] font-bold text-ink">{formatAzn(promo ? total : subtotal)}</span>
              </div>
              <Link
                href={checkoutHref}
                onClick={onClose}
                className={dButtonVariants({ size: "xl", className: "w-full px-4" })}
              >
                {t("CartDrawer.placeOrder")}{promo ? ` · ${formatAzn(total)}` : ""}
                <ArrowRight size={18} aria-hidden="true" />
              </Link>
              <p className="flex items-center justify-center gap-1.5 text-center text-[13px] text-muted-foreground">
                <Truck size={14} aria-hidden="true" />
                {t("CartDrawer.delivery")} {freeDelivery ? <span className="font-medium text-success">{t("CartDrawer.free")}</span> : t("CartDrawer.deliveryAtOrder")}
              </p>
            </div>
          </footer>
        )}
      </aside>
    </>
  );
}

/**
 * Skeleton for the cart sheet while item details load: three line rows and the totals area.
 * Uses the Design D shimmer, which stops under reduced motion.
 */
export function CartDrawerSkeleton() {
  return (
    <div className="flex h-full flex-col" aria-hidden="true">
      <div className="flex-1 px-5">
        {Array.from({ length: 3 }, (_, i) => (
          <div key={i} className="flex gap-3 border-b border-border py-4">
            <Skeleton className="h-20 w-16 shrink-0 rounded-[10px]" />
            <div className="flex min-w-0 flex-1 flex-col gap-2">
              <Skeleton className="h-4 w-3/4 rounded-md" />
              <Skeleton className="h-3 w-1/3 rounded-md" />
              <Skeleton className="mt-auto h-9 w-28 rounded-[10px]" />
            </div>
          </div>
        ))}
      </div>
      <div className="space-y-3 border-t border-border px-5 py-4">
        <div className="flex items-center justify-between">
          <Skeleton className="h-5 w-16 rounded-md" />
          <Skeleton className="h-6 w-24 rounded-md" />
        </div>
        <Skeleton className="h-[52px] w-full rounded-[10px]" />
      </div>
    </div>
  );
}
