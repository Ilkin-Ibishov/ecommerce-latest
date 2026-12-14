import { couponItems } from "@/lib/cart/coupon-items";
import { apiFetch } from "@/lib/api-client";
import { useEffect, useRef, useState } from "react";
import { Link } from "wouter";
import { X, Minus, Plus, ShoppingBag, Trash2, Truck, Tag, ChevronDown, CheckCircle, Package } from "lucide-react";
import { useCart } from "@/lib/cart/context";
import { useI18n } from "@/lib/i18n/context";
import { useSettings } from "@/lib/settings/context";
import { Shimmer } from "@/components/ui/shimmer";

const PROMO_STORAGE_KEY = "ilk_promo";

interface CartDrawerProps {
  open: boolean;
  onClose: () => void;
  locale: string;
}

export default function CartDrawer({ open, onClose, locale }: CartDrawerProps) {
  const { items, subtotal, updateQty, removeItem, itemCount } = useCart();
  const { t } = useI18n();
  const drawerRef = useRef<HTMLDivElement>(null);

  const [promoOpen, setPromoOpen] = useState(false);
  const [promoCode, setPromoCode] = useState("");
  const [promoLoading, setPromoLoading] = useState(false);
  const [promoError, setPromoError] = useState("");
  const [promo, setPromo] = useState<{ code: string; discount_amount: number; description?: string } | null>(null);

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

  const { settings } = useSettings();
  const threshold =
    settings.delivery_fee_azn !== null && settings.free_delivery_threshold_azn !== null
      ? Number(settings.free_delivery_threshold_azn)
      : null;
  const hasThreshold = threshold !== null && threshold > 0;
  const progressPct = hasThreshold ? Math.min(100, (subtotal / threshold) * 100) : 0;
  const remaining = hasThreshold ? Math.max(0, threshold - subtotal) : 0;
  const freeDelivery = hasThreshold ? subtotal >= threshold : false;
  const discountAmount = promo?.discount_amount ?? 0;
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
        setPromoError(data.error ?? t("CartDrawer.invalidPromo"));
        setPromo(null);
        localStorage.removeItem(PROMO_STORAGE_KEY);
      } else {
        const applied = { code: promoCode.trim(), discount_amount: data.discount_amount, description: data.description };
        setPromo(applied);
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
      {open && (
        <div className="fixed inset-0 z-40 bg-black/40 backdrop-blur-sm" onClick={onClose} />
      )}
      <div
        ref={drawerRef}
        className={`fixed top-0 right-0 z-50 h-full w-full max-w-md bg-background shadow-2xl flex flex-col transition-transform duration-300 ease-[cubic-bezier(0.2,0.8,0.2,1)] ${open ? "translate-x-0" : "translate-x-full"}`}
      >
        <div className="flex items-center justify-between px-5 py-4 border-b border-border">
          <div className="font-bold text-lg flex items-center gap-2">
            <ShoppingBag size={20} />
            {t("CartDrawer.cart")}
            {itemCount > 0 && (
              <span className="text-sm bg-primary text-primary-foreground rounded-full px-2 py-0.5 font-medium">{itemCount}</span>
            )}
          </div>
          <button onClick={onClose} className="p-2 rounded-lg hover:bg-accent transition focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring" aria-label={t("Aria.closeCart")}>
            <X size={20} />
          </button>
        </div>

        {/* Free delivery progress bar */}
        {items.length > 0 && hasThreshold && threshold !== null && (
          <div className="px-5 py-3 bg-muted/40 border-b border-border">
            <div className="flex items-center justify-between text-xs mb-1.5">
              <span className="flex items-center gap-1 font-medium">
                <Truck size={13} className={freeDelivery ? "text-green-600" : "text-muted-foreground"} />
                {freeDelivery
                  ? <span className="text-green-600 font-semibold">{t("CartDrawer.freeDeliveryEarned")}</span>
                  : <span><strong>{remaining.toFixed(2)} AZN</strong> {t("CartDrawer.addMoreForFreeDelivery")}</span>
                }
              </span>
              <span className="text-muted-foreground">{threshold} AZN</span>
            </div>
            <div className="w-full bg-border rounded-full h-2">
              <div
                className={`h-2 rounded-full transition-all duration-700 ease-out ${freeDelivery ? "bg-green-500" : "bg-primary"}`}
                style={{ width: `${progressPct}%` }}
              />
            </div>
          </div>
        )}

        <div className="flex-1 overflow-y-auto overscroll-contain px-5 py-4">
          {items.length === 0 ? (
            <div className="flex flex-col items-center justify-center h-full gap-4 text-center">
              <ShoppingBag size={48} className="text-muted-foreground/30" />
              <p className="text-muted-foreground">{t("CartDrawer.emptyCart")}</p>
              <button onClick={onClose} className="text-sm text-brand hover:underline">{t("CartDrawer.continueShopping")}</button>
            </div>
          ) : (
            <ul className="space-y-3">
              {items.map((item) => (
                <li key={item.product_id} className="img-fade-in flex gap-3 p-3 rounded-xl border border-border bg-card">
                  <Link href={`/${locale}/products/${item.slug}`} onClick={onClose}
                    className="w-16 h-16 rounded-lg overflow-hidden bg-muted shrink-0 block">
                    {item.image ? (
                      <img src={item.image} alt={item.title} className="object-cover w-full h-full" />
                    ) : (
                      <div className="w-full h-full flex items-center justify-center text-muted-foreground">
                        <Package size={20} aria-hidden="true" />
                      </div>
                    )}
                  </Link>
                  <div className="flex-1 min-w-0">
                    <Link href={`/${locale}/products/${item.slug}`} onClick={onClose}
                      className="text-sm font-medium line-clamp-2 hover:text-brand transition block">
                      {item.title}
                    </Link>
                    <p className="text-brand font-bold text-sm mt-1">{item.price.toFixed(2)} AZN</p>
                    <div className="flex items-center gap-0 mt-2 border border-border rounded-lg w-fit touch-manipulation">
                      <button onClick={() => updateQty(item.product_id, item.quantity - 1)}
                        className="w-9 h-9 flex items-center justify-center hover:bg-accent active:bg-accent transition rounded-l-lg text-muted-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
                        aria-label={t("Aria.decreaseQuantity")}>
                        <Minus size={14} />
                      </button>
                      <span className="w-9 text-center text-sm font-medium">{item.quantity}</span>
                      <button onClick={() => updateQty(item.product_id, item.quantity + 1)}
                        className="w-9 h-9 flex items-center justify-center hover:bg-accent active:bg-accent transition rounded-r-lg text-muted-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
                        aria-label={t("Aria.increaseQuantity")}>
                        <Plus size={14} />
                      </button>
                    </div>
                  </div>
                  <div className="flex flex-col items-end justify-between shrink-0">
                    <button onClick={() => removeItem(item.product_id)}
                      className="text-muted-foreground hover:text-destructive active:text-destructive transition p-2 -m-1 touch-manipulation focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring rounded"
                      aria-label={t("Aria.removeItem")}>
                      <Trash2 size={16} />
                    </button>
                    <p className="text-sm font-bold">{(item.price * item.quantity).toFixed(2)} AZN</p>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>

        {items.length > 0 && (
          <div className="border-t border-border">
            {/* Promo code section */}
            <div className="px-5 pt-3 pb-2 border-b border-border/60">
              <button
                onClick={() => setPromoOpen((v) => !v)}
                className="flex items-center gap-1.5 text-xs text-muted-foreground hover:text-foreground transition w-full"
              >
                <Tag size={12} />
                <span className="flex-1 text-left">
                  {promo ? (
                    <span className="text-green-600 font-medium flex items-center gap-1">
                      <CheckCircle size={12} /> {t("CartDrawer.promoApplied")} <strong>{promo.code}</strong>
                    </span>
                  ) : t("CartDrawer.promoQuestion")}
                </span>
                <ChevronDown size={12} className={`transition-transform duration-200 ${promoOpen ? "rotate-180" : ""}`} />
              </button>

              {promoOpen && (
                <div className="mt-2 space-y-1.5">
                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={promoCode}
                      onChange={(e) => { setPromoCode(e.target.value.toUpperCase()); setPromoError(""); }}
                      onKeyDown={(e) => e.key === "Enter" && applyPromo()}
                      placeholder={t("CartDrawer.enterCode")}
                      className="flex-1 px-2.5 py-1.5 rounded-lg border border-border bg-background text-xs focus:outline-none focus:ring-2 focus:ring-ring uppercase tracking-wider"
                    />
                    {promo ? (
                      <button
                        onClick={clearPromo}
                        className="px-3 py-1.5 rounded-lg bg-muted text-xs font-medium hover:bg-destructive/10 hover:text-destructive transition"
                      >
                        {t("CartDrawer.remove")}
                      </button>
                    ) : (
                      <button
                        onClick={applyPromo}
                        disabled={promoLoading || !promoCode.trim()}
                        className="px-3 py-1.5 rounded-lg bg-secondary text-xs font-medium hover:bg-secondary/80 transition disabled:opacity-50"
                      >
                        {promoLoading ? "…" : t("CartDrawer.apply")}
                      </button>
                    )}
                  </div>
                  {promoError && <p className="text-destructive text-[11px]">{promoError}</p>}
                  {promo && (
                    <p className="text-green-600 text-[11px] font-medium">
                      ✓ -{promo.discount_amount.toFixed(2)} AZN endirim tətbiq edildi
                      {promo.description ? ` — ${promo.description}` : ""}
                    </p>
                  )}
                </div>
              )}
            </div>

            {/* Totals + checkout */}
            <div className="px-5 py-4 space-y-3">
              {promo ? (
                <div className="space-y-1.5 text-sm">
                  <div className="flex justify-between text-muted-foreground">
                    <span>{t("CartDrawer.subtotal")}</span>
                    <span>{subtotal.toFixed(2)} AZN</span>
                  </div>
                  <div className="flex justify-between text-green-600 font-medium">
                    <span>{t("CartDrawer.discount")} ({promo.code})</span>
                    <span>-{discountAmount.toFixed(2)} AZN</span>
                  </div>
                  <div className="flex justify-between font-bold text-lg border-t border-border pt-2">
                    <span>{t("CartDrawer.total")}</span>
                    <span className="text-brand">{total.toFixed(2)} AZN</span>
                  </div>
                </div>
              ) : (
                <div className="flex justify-between font-bold text-lg">
                  <span>{t("CartDrawer.total")}</span>
                  <span className="text-brand">{subtotal.toFixed(2)} AZN</span>
                </div>
              )}
              <p className="text-xs text-muted-foreground flex items-center gap-1">
                <Truck size={12} />
                {t("CartDrawer.delivery")} {freeDelivery ? <span className="text-green-600 font-medium">{t("CartDrawer.free")}</span> : t("CartDrawer.deliveryAtOrder")}
              </p>
              <Link href={checkoutHref} onClick={onClose}
                className="block w-full text-center bg-primary text-primary-foreground font-semibold py-3 rounded-xl hover:bg-primary/90 transition">
                {t("CartDrawer.placeOrder")}{promo ? ` · ${total.toFixed(2)} AZN` : ""}
              </Link>
            </div>
          </div>
        )}
      </div>
    </>
  );
}

/**
 * Skeleton loading state for the CartDrawer.
 * Displays 3 placeholder item rows and a totals area wrapped in Shimmer.
 * Can be shown conditionally while cart item details are being fetched.
 */
export function CartDrawerSkeleton() {
  return (
    <div className="flex flex-col h-full">
      {/* Item rows placeholder */}
      <div className="flex-1 px-5 py-4 space-y-3">
        {Array.from({ length: 3 }, (_, i) => (
          <div key={i} className="flex gap-3 p-3 rounded-xl border border-border">
            {/* Image placeholder */}
            <Shimmer className="w-16 h-16 rounded-lg shrink-0" />
            {/* Title + price placeholders */}
            <div className="flex-1 min-w-0 space-y-2">
              <Shimmer className="h-4 w-3/4 rounded" />
              <Shimmer className="h-3 w-1/2 rounded" />
              <Shimmer className="h-8 w-24 rounded-lg" />
            </div>
            {/* Line total placeholder */}
            <div className="flex flex-col items-end justify-between shrink-0">
              <Shimmer className="h-4 w-4 rounded" />
              <Shimmer className="h-4 w-14 rounded" />
            </div>
          </div>
        ))}
      </div>

      {/* Totals area placeholder */}
      <div className="border-t border-border px-5 py-4 space-y-3">
        <div className="flex justify-between items-center">
          <Shimmer className="h-5 w-16 rounded" />
          <Shimmer className="h-5 w-20 rounded" />
        </div>
        <Shimmer className="h-3 w-40 rounded" />
        <Shimmer className="h-12 w-full rounded-xl" />
      </div>
    </div>
  );
}
