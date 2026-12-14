import { couponItems } from "@/lib/cart/coupon-items";
import { apiFetch } from "@/lib/api-client";
import { useState, useEffect, useRef } from "react";
import { Link } from "wouter";
import { Trash2, Tag, CheckCircle, ShoppingBag } from "lucide-react";
import { useCart } from "@/lib/cart/context";
import { useSettings } from "@/lib/settings/context";
import { quoteDelivery, goodsTotal, orderTotal } from "@workspace/order-pricing";
import { createClient } from "@/lib/supabase/client";
import { LoginModal } from "@/components/auth/LoginModal";
import { useProfile } from "@/lib/hooks/useProfile";
import { useI18n } from "@/lib/i18n/context";
import { toastCouponApplied } from "@/hooks/use-toast";
import CheckoutSteps from "@/components/storefront/CheckoutSteps";
import { DeliveryPicker } from "@/components/delivery/DeliveryPicker";
import { useDeliveryOptions, feeOf } from "@/lib/delivery";

const PROMO_STORAGE_KEY = "ilk_promo";
const CHECKOUT_DRAFT_KEY = "checkout_form_draft";

function loadCheckoutDraft() {
  try {
    const saved = sessionStorage.getItem(CHECKOUT_DRAFT_KEY);
    if (saved) {
      const parsed = JSON.parse(saved);
      return {
        customer_name: parsed.customer_name ?? "",
        customer_phone: parsed.customer_phone ?? "",
        delivery_address: parsed.delivery_address ?? "",
        notes: parsed.notes ?? "",
      };
    }
  } catch { /* ignore */ }
  return { customer_name: "", customer_phone: "", delivery_address: "", notes: "" };
}

export default function CheckoutPage({ locale }: { locale: string }) {
  const { items, subtotal, removeItem, clearCart, updateQty, setPrice } = useCart();
  const supabase = createClient();
  const { profile } = useProfile();
  const { settings, refreshSettings } = useSettings();
  const { t } = useI18n();

  const [user, setUser] = useState<any>(null);
  const [showLogin, setShowLogin] = useState(false);
  const [loading, setLoading] = useState(false);
  const [placed, setPlaced] = useState(false);
  const [placedTotal, setPlacedTotal] = useState(0);
  const [placedFee, setPlacedFee] = useState<number | null>(null);
  const [orderId, setOrderId] = useState("");
  const [error, setError] = useState("");
  // One Idempotency-Key per order attempt, kept until the server answers, so a retry after a timeout or a
  // double tap cannot place a second order (stock audit AR-13).
  const attemptKey = useRef<string | null>(null);
  const [couponCode, setCouponCode] = useState("");
  const [couponLoading, setCouponLoading] = useState(false);
  const [couponError, setCouponError] = useState("");
  const [coupon, setCoupon] = useState<any>(null);
  const [form, setForm] = useState(loadCheckoutDraft);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  // S10: the city and delivery method, once the store has set up methods (otherwise its old fee rule applies).
  const [city, setCity] = useState("");
  const [methodId, setMethodId] = useState("");
  const delivery = useDeliveryOptions(city);

  // Persist form draft to sessionStorage so language switches don't lose data
  useEffect(() => {
    try {
      sessionStorage.setItem(CHECKOUT_DRAFT_KEY, JSON.stringify(form));
    } catch { /* ignore */ }
  }, [form]);

  useEffect(() => {
    supabase.auth.getUser().then(({ data }: any) => setUser(data.user ?? null));
    const { data: { subscription } } = supabase.auth.onAuthStateChange((_: any, session: any) => setUser(session?.user ?? null));
    return () => subscription.unsubscribe();
  }, []);

  // Refresh cart prices from the server to detect stale/changed prices
  const [priceRefreshed, setPriceRefreshed] = useState(false);
  useEffect(() => {
    if (items.length === 0 || priceRefreshed) return;
    const productIds = items.map((i) => i.product_id);
    apiFetch("/products/prices", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ product_ids: productIds }),
    })
      .then((r) => r.ok ? r.json() : null)
      .then((priceMap) => {
        if (!priceMap) return;
        for (const item of items) {
          const server = priceMap[item.product_id];
          if (!server || !Number.isFinite(Number(server.price)) || Number(server.price) <= 0) {
            // Product no longer exists or has invalid price — remove from cart
            removeItem(item.product_id);
          } else if (server.available === null) {
            // Non-tracked item is unlimited — do not remove and do not clamp its quantity; still apply a price change
            if (server.price !== item.price) {
              setPrice(item.product_id, server.price);
            }
          } else {
            const serverStock = typeof server.available === "number" ? server.available : server.stock;
            if (serverStock <= 0) {
              removeItem(item.product_id);
            } else {
              if (server.price !== item.price) {
                setPrice(item.product_id, server.price);
              }
              if (item.quantity > serverStock) {
                updateQty(item.product_id, serverStock);
              }
            }
          }
        }
        setPriceRefreshed(true);
      })
      .catch(() => { /* non-blocking — checkout still works with local prices */ });
  }, [items.length]);

  // Pre-fill name and address from saved profile (only when fields are still empty)
  useEffect(() => {
    if (!profile) return;
    setForm((f) => ({
      ...f,
      customer_name: f.customer_name || profile.full_name || "",
      customer_phone: f.customer_phone || profile.phone || "",
      delivery_address: f.delivery_address || profile.default_address || "",
    }));
  }, [profile]);

  // Pre-fill promo code from cart drawer (localStorage) or URL query param
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const promoParam = params.get("promo");

    if (promoParam) {
      setCouponCode(promoParam.toUpperCase());
      return;
    }

    try {
      const saved = localStorage.getItem(PROMO_STORAGE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (parsed.code) {
          setCouponCode(parsed.code);
          setCoupon(parsed);
        }
      }
    } catch { /* ignore */ }
  }, []);

  const discountAmount = coupon?.discount_amount ?? 0;
  const goodsAmt = goodsTotal(subtotal, discountAmount);
  const chosenMethod = delivery.hasMethods ? delivery.methods.find((m) => m.id === methodId) ?? null : null;
  const deliveryQuote = delivery.hasMethods
    ? (chosenMethod ? feeOf(chosenMethod, goodsAmt) : null)
    : quoteDelivery(subtotal, {
      delivery_fee_azn: settings.delivery_fee_azn,
      free_delivery_threshold_azn: settings.free_delivery_threshold_azn,
    });
  const total = deliveryQuote !== null ? orderTotal(subtotal, discountAmount, deliveryQuote.fee) : goodsAmt;

  const applyCoupon = async (code?: string) => {
    const codeToApply = (code ?? couponCode).trim();
    if (!codeToApply) return;
    setCouponError(""); setCouponLoading(true);
    try {
      const res = await apiFetch("/coupons/validate", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code: codeToApply, subtotal, items: couponItems(items) }),
      });
      const data = await res.json();
      if (!res.ok) { setCouponError(data.error ?? t("Checkout.invalidCoupon")); setCoupon(null); }
      else {
        setCoupon(data);
        setCouponCode(codeToApply);
        localStorage.setItem(PROMO_STORAGE_KEY, JSON.stringify({ code: codeToApply, ...data }));
        toastCouponApplied(t, data.description ?? codeToApply);
      }
    } catch { setCouponError(t("Checkout.couponCheckFailed")); }
    finally { setCouponLoading(false); }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    // Client-side validation
    const errors: Record<string, string> = {};
    if (!form.customer_name.trim()) errors.customer_name = t("Checkout.fieldRequired");
    if (!form.customer_phone.trim()) {
      errors.customer_phone = t("Checkout.fieldRequired");
    } else {
      const digits = form.customer_phone.replace(/\D/g, "");
      const normalized = digits.startsWith("994") ? `+${digits}` : digits.startsWith("0") ? `+994${digits.slice(1)}` : `+994${digits}`;
      if (!/^\+994\d{9}$/.test(normalized)) errors.customer_phone = t("Checkout.invalidPhone");
    }
    if (!form.delivery_address.trim()) errors.delivery_address = t("Checkout.fieldRequired");
    if (delivery.hasMethods && !city) errors.city = t("Delivery.cityRequired");
    if (delivery.hasMethods && city && !chosenMethod) errors.delivery_method = t("Delivery.methodRequired");
    if (Object.keys(errors).length > 0) { setFieldErrors(errors); return; }
    setFieldErrors({});

    if (!user) { setShowLogin(true); return; }
    if (items.length === 0) return;
    setError(""); setLoading(true);
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session?.access_token) { setShowLogin(true); setLoading(false); return; }

      attemptKey.current ??= crypto.randomUUID();
      const res = await apiFetch("/orders", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Idempotency-Key": attemptKey.current,
        },
        auth: "user",
        body: JSON.stringify({
          items: items.map((i) => ({ product_id: i.product_id, quantity: i.quantity })),
          ...form,
          coupon_code: coupon ? couponCode : undefined,
          displayed_total: goodsAmt,
          displayed_delivery_fee: deliveryQuote !== null ? deliveryQuote.fee : undefined,
          ...(chosenMethod ? { city, delivery_method_id: chosenMethod.id } : {}),
        }),
      });
      // The server answered: a 5xx may still be retried with the same key, anything else starts a new attempt.
      if (res.status < 500) attemptKey.current = null;
      const data = await res.json();
      if (!res.ok) {
        if (res.status === 409 && data.error === "total_changed") {
          if (data.prices) {
            for (const item of items) {
              if (data.prices[item.product_id] !== undefined) {
                setPrice(item.product_id, data.prices[item.product_id]);
              }
            }
          }
          await refreshSettings();
          setError(t("Checkout.totalChanged").replace("{amount}", Number(data.total).toFixed(2)));
          return;
        }
        const deliveryError: Record<string, string> = {
          delivery_method_unavailable: "Delivery.methodUnavailable",
          delivery_required: "Delivery.methodRequired",
          no_delivery_method: "Delivery.noMethods",
          unknown_city: "Delivery.cityRequired",
        };
        if (typeof data.error === "string" && deliveryError[data.error]) {
          setMethodId("");
          setError(t(deliveryError[data.error]));
          return;
        }
        setError(data.error ?? "Failed to place order");
        return;
      }
      setOrderId(data.orderId);
      setPlacedTotal(data.total ?? total);
      setPlacedFee(data.delivery_fee ?? null);
      setPlaced(true);
      clearCart();
      localStorage.removeItem(PROMO_STORAGE_KEY);
      sessionStorage.removeItem(CHECKOUT_DRAFT_KEY);
    } catch { setError("Network error. Please try again."); }
    finally { setLoading(false); }
  };

  if (placed) return (
    <div className="container mx-auto px-4 py-16 max-w-lg text-center">
      <div className="text-left"><CheckoutSteps current={3} /></div>
      <div className="w-20 h-20 rounded-full bg-green-500/20 flex items-center justify-center mx-auto mb-6">
        <CheckCircle size={40} className="text-green-500" />
      </div>
      <h1 className="text-2xl font-bold mb-2">{t("Checkout.orderAccepted")}</h1>
      <p className="text-muted-foreground mb-2">{t("Checkout.thankYou").replace("{name}", form.customer_name)}</p>
      <p className="text-sm text-muted-foreground mb-1">{t("Checkout.orderId")} <span className="font-mono font-medium">#{orderId.slice(0, 8).toUpperCase()}</span></p>
      <p className="text-sm text-muted-foreground mb-8">
        {t(placedFee === null ? "Checkout.courierWillCallGoods" : "Checkout.courierWillCall").replace("{phone}", form.customer_phone).replace("{amount}", placedTotal.toFixed(2))}
      </p>
      <div className="flex flex-col sm:flex-row gap-3 justify-center">
        <Link href={`/${locale}/profile`} className="inline-block bg-primary text-primary-foreground px-8 py-3 rounded-xl font-semibold hover:bg-primary/90 transition">
          {t("Checkout.trackOrder")}
        </Link>
        <Link href={`/${locale}`} className="inline-block border border-border px-8 py-3 rounded-xl font-semibold hover:bg-accent transition">
          {t("Checkout.continueShopping")}
        </Link>
      </div>
    </div>
  );

  if (items.length === 0) return (
    <div className="container mx-auto px-4 py-16 text-center">
      <ShoppingBag size={48} className="mx-auto text-muted-foreground/30 mb-4" />
      <p className="text-muted-foreground mb-4">{t("Checkout.emptyCart")}</p>
      <Link href={`/${locale}/products`} className="text-brand hover:underline text-sm">{t("Checkout.viewProducts")}</Link>
    </div>
  );

  return (
    <div className="container mx-auto px-4 py-8 max-w-4xl">
      <h1 className="text-2xl font-bold mb-4">{t("Checkout.placeOrder")}</h1>
      <CheckoutSteps current={2} />
      <div className="grid grid-cols-1 lg:grid-cols-[1fr_380px] gap-8">
        <form onSubmit={handleSubmit} className="space-y-5">
          <div className="bg-card border border-border rounded-xl p-5 space-y-4">
            <h2 className="font-semibold">{t("Checkout.yourInfo")}</h2>
            {!user && (
              <div className="bg-primary/10 text-brand text-sm px-4 py-3 rounded-lg">
                {t("Checkout.signInRequired")}{" "}
                <button type="button" onClick={() => setShowLogin(true)} className="underline font-medium">{t("Checkout.signInLink")}</button>.
              </div>
            )}
            <div className="grid sm:grid-cols-2 gap-4">
              <Field id="checkout-name" autoComplete="name" label={t("Checkout.nameLabel")} value={form.customer_name} onChange={(v) => { setForm((f) => ({ ...f, customer_name: v })); setFieldErrors((e) => ({ ...e, customer_name: "" })); }} placeholder={t("Checkout.namePlaceholder")} required maxLength={100} error={fieldErrors.customer_name} />
              <Field id="checkout-phone" autoComplete="tel" inputMode="tel" label={t("Checkout.phoneLabel")} value={form.customer_phone} onChange={(v) => { setForm((f) => ({ ...f, customer_phone: v })); setFieldErrors((e) => ({ ...e, customer_phone: "" })); }} placeholder={t("Checkout.phonePlaceholder")} type="tel" required maxLength={25} error={fieldErrors.customer_phone} />
            </div>
            <Field id="checkout-address" autoComplete="street-address" label={t("Checkout.addressLabel")} value={form.delivery_address} onChange={(v) => { setForm((f) => ({ ...f, delivery_address: v })); setFieldErrors((e) => ({ ...e, delivery_address: "" })); }} placeholder={t("Checkout.addressPlaceholder")} required maxLength={250} error={fieldErrors.delivery_address} />
            <DeliveryPicker
              options={delivery}
              city={city}
              methodId={methodId}
              goods={goodsAmt}
              onCityChange={(c) => { setCity(c); setMethodId(""); setFieldErrors((e) => ({ ...e, city: "", delivery_method: "" })); }}
              onMethodChange={(m) => { setMethodId(m); setFieldErrors((e) => ({ ...e, delivery_method: "" })); }}
              cityError={fieldErrors.city}
              methodError={fieldErrors.delivery_method}
            />
            <div>
              <label htmlFor="checkout-notes" className="block text-sm font-medium mb-1">{t("Checkout.notesLabel")}</label>
              <textarea id="checkout-notes" value={form.notes} onChange={(e) => setForm((f) => ({ ...f, notes: e.target.value }))}
                placeholder={t("Checkout.notesPlaceholder")} rows={2} maxLength={500}
                className="w-full px-3 py-2 rounded-lg border border-border bg-background text-sm focus:outline-none focus:ring-2 focus:ring-ring resize-none" />
            </div>
          </div>

          <div className="bg-card border border-border rounded-xl p-5">
            <h2 className="font-semibold mb-3 flex items-center gap-2"><Tag size={16} />{t("Checkout.promoCode")}</h2>
            {coupon ? (
              <div className="flex items-center gap-3">
                <div className="flex-1 flex items-center gap-2 px-3 py-2 rounded-lg bg-green-50 dark:bg-green-950/20 border border-green-200 dark:border-green-900/40 text-green-700 dark:text-green-400 text-sm">
                  <CheckCircle size={14} />
                  <span className="font-medium">{couponCode}</span>
                  <span className="text-xs opacity-80">— -{discountAmount.toFixed(2)} AZN {t("Checkout.discount").toLowerCase()}</span>
                </div>
                <button type="button" onClick={() => { setCoupon(null); setCouponCode(""); localStorage.removeItem(PROMO_STORAGE_KEY); }}
                  className="px-3 py-2 rounded-lg border border-border text-xs text-muted-foreground hover:text-destructive hover:border-destructive/50 transition">
                  {t("Checkout.remove")}
                </button>
              </div>
            ) : (
              <>
                <div className="flex gap-2">
                  <label htmlFor="checkout-coupon" className="sr-only">{t("Checkout.promoCode")}</label>
                  <input id="checkout-coupon" type="text" value={couponCode} onChange={(e) => setCouponCode(e.target.value.toUpperCase())}
                    onKeyDown={(e) => e.key === "Enter" && (e.preventDefault(), applyCoupon())}
                    placeholder={t("Checkout.enterCode")}
                    maxLength={50}
                    className="flex-1 px-3 py-2 rounded-lg border border-border bg-background text-sm focus:outline-none focus:ring-2 focus:ring-ring uppercase tracking-wide" />
                  <button type="button" onClick={() => applyCoupon()} disabled={couponLoading || !couponCode.trim()}
                    className="px-4 py-2 rounded-lg bg-secondary text-sm font-medium hover:bg-secondary/80 transition disabled:opacity-50">
                    {couponLoading ? "…" : t("Checkout.apply")}
                  </button>
                </div>
                {couponError && <p className="text-destructive text-xs mt-1">{couponError}</p>}
              </>
            )}
          </div>

          {error && <div className="bg-destructive/10 text-destructive text-sm px-4 py-3 rounded-lg">{error}</div>}

          <button type="submit" disabled={loading}
            className="w-full bg-primary text-primary-foreground font-bold py-4 rounded-xl hover:bg-primary/90 transition disabled:opacity-60 text-lg">
            {loading
              ? t("Checkout.placingOrder")
              : deliveryQuote === null
              ? `${t("Checkout.goodsTotal")} · ${goodsAmt.toFixed(2)} AZN`
              : `${t("Checkout.placeOrder")} · ${total.toFixed(2)} AZN`}
          </button>
          <p className="text-xs text-center text-muted-foreground">{t("Checkout.cashPayment")}</p>
        </form>

        <div className="space-y-3">
          <div className="bg-card border border-border rounded-xl p-5">
            <h2 className="font-semibold mb-4">{t("Checkout.orderSummary")}</h2>
            <ul className="space-y-3 divide-y divide-border">
              {items.map((item) => (
                <li key={item.product_id} className="flex gap-3 pt-3 first:pt-0">
                  <div className="w-12 h-12 rounded-lg overflow-hidden bg-muted shrink-0">
                    {item.image ? <img src={item.image} alt={item.title} className="object-cover w-full h-full" />
                      : <div className="w-full h-full bg-muted" />}
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-medium line-clamp-2">{item.title}</p>
                    <p className="text-xs text-muted-foreground">×{item.quantity}</p>
                  </div>
                  <div className="text-right shrink-0">
                    <p className="text-sm font-bold">{(item.price * item.quantity).toFixed(2)} AZN</p>
                    <button type="button" onClick={() => removeItem(item.product_id)} className="text-muted-foreground hover:text-destructive transition">
                      <Trash2 size={12} />
                    </button>
                  </div>
                </li>
              ))}
            </ul>
            <div className="border-t border-border mt-4 pt-4 space-y-2">
              <div className="flex justify-between text-sm"><span>{t("Checkout.subtotal")}</span><span>{subtotal.toFixed(2)} AZN</span></div>
              {coupon && <div className="flex justify-between text-sm text-green-600"><span>{t("Checkout.discount")}</span><span>-{discountAmount.toFixed(2)} AZN</span></div>}
              <div className="flex justify-between text-sm">
                <span>{t("Checkout.delivery")}</span>
                <span>
                  {deliveryQuote === null ? (
                    <span className="text-muted-foreground">{t(delivery.hasMethods ? "Delivery.chooseMethod" : "Checkout.deliveryToldAtConfirmation")}</span>
                  ) : deliveryQuote.fee === 0 ? (
                    <span className="text-green-600">{t("Checkout.free")}</span>
                  ) : (
                    <span>{deliveryQuote.fee.toFixed(2)} AZN</span>
                  )}
                </span>
              </div>
              <div className="flex justify-between font-bold text-lg border-t border-border pt-3 mt-1">
                <span>{deliveryQuote === null ? t("Checkout.goodsTotal") : t("Checkout.total")}</span>
                <span className="text-brand">{(deliveryQuote === null ? goodsAmt : total).toFixed(2)} AZN</span>
              </div>
            </div>
            {deliveryQuote === null && !delivery.hasMethods && (
              <p className="text-xs text-muted-foreground mt-3 pt-3 border-t border-border">
                {t("Checkout.deliveryExplanation")}
              </p>
            )}
          </div>
        </div>
      </div>

      <LoginModal open={showLogin} onClose={() => setShowLogin(false)}
        onSuccess={() => supabase.auth.getUser().then(({ data }: any) => setUser(data.user))} />
    </div>
  );
}

function Field({ id, label, value, onChange, placeholder, type = "text", inputMode, autoComplete, required, error, maxLength }: {
  id: string; label: string; value: string; onChange: (v: string) => void; placeholder?: string; type?: string; inputMode?: React.HTMLAttributes<HTMLInputElement>["inputMode"]; autoComplete?: string; required?: boolean; error?: string; maxLength?: number;
}) {
  return (
    <div>
      <label htmlFor={id} className="block text-sm font-medium mb-1">{label}</label>
      <input id={id} type={type} inputMode={inputMode} autoComplete={autoComplete} value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} required={required} maxLength={maxLength}
        className={`w-full px-3 py-2 rounded-lg border bg-background text-sm focus:outline-none focus:ring-2 focus:ring-ring ${error ? "border-destructive" : "border-border"}`} />
      {error && <p className="text-destructive text-xs mt-1">{error}</p>}
    </div>
  );
}
