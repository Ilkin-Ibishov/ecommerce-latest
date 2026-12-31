import { usePageTitle } from "@/lib/usePageTitle";
import { couponItems, isStoredPromo, PROMO_STORAGE_KEY } from "@/lib/cart/coupon-items";
import { readStored, removeStored, writeStored } from "@/lib/safe-storage";
import { useCouponRecheck } from "@/lib/cart/use-coupon-recheck";
import { apiFetch } from "@/lib/api-client";
import { couponErrorText, orderErrorText } from "@/lib/checkout-errors";
import { formatAmount, formatAzn } from "@/lib/format-money";
import { useState, useEffect, useRef, useCallback, useContext, useMemo } from "react";
import { QueryClientContext } from "@tanstack/react-query";
import { Link } from "wouter";
import { ShoppingBag } from "lucide-react";
import { useCart, type CartItem } from "@/lib/cart/context";
import { cartItemKey } from "@/lib/cart/validation";
import { useSettings } from "@/lib/settings/context";
import { quoteDelivery, goodsTotal, orderTotal } from "@workspace/order-pricing";
import { useStorefrontAuth } from "@/lib/auth/storefront-auth";
import { createClient } from "@/lib/supabase/client";
import { formatPhone, isValidPhone, startSession, type SignInResult } from "@/components/auth/login-flow";
import { useProfile } from "@/lib/hooks/useProfile";
import { useI18n } from "@/lib/i18n/context";
import { toastCouponApplied } from "@/hooks/use-toast";
import CheckoutSteps from "@/components/storefront/CheckoutSteps";
import { DeliveryPicker } from "@/components/delivery/DeliveryPicker";
import { DeliveryKindPicker } from "@/components/delivery/DeliveryKindPicker";
import { DeliveryTimePicker } from "@/components/delivery/DeliveryTimePicker";
import { feeOf } from "@/lib/delivery";
import { formatDeliveryWindow, orderTimeText, type OrderSchedule } from "@/lib/delivery-time";
import { useOrderDelivery } from "@/components/delivery/useOrderDelivery";
import { Field } from "@/components/ui/field";
import { Input, Textarea } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { CheckoutSection } from "@/components/storefront/checkout/CheckoutSection";
import { CheckoutGiftBlock } from "@/components/storefront/checkout/CheckoutGiftBlock";
import { EMPTY_GIFT, giftBody, giftErrors, giftPrepaid, wrapChoice, type GiftForm } from "@/lib/checkout-gift";
import { readGiftIntent, setGiftIntent } from "@/lib/cart/gift-intent";
import { CheckoutSummary } from "@/components/storefront/checkout/CheckoutSummary";
import { CheckoutCoupon } from "@/components/storefront/checkout/CheckoutCoupon";
import { CheckoutSubmit } from "@/components/storefront/checkout/CheckoutSubmit";
import { CheckoutPayBar } from "@/components/storefront/checkout/CheckoutPayBar";
import { CheckoutSuccess } from "@/components/storefront/checkout/CheckoutSuccess";
import { FreeDeliveryBar } from "@/components/storefront/cart/FreeDeliveryBar";
import { EmptyState } from "@/components/ui/empty-state";
import { Notice } from "@/components/ui/notice";
import { Skeleton } from "@/components/ui/skeleton";
import { AddressDetailsFields } from "@/components/delivery/AddressDetailsFields";
import { addressDetailsBody, applyPickedPlace, ADDRESS_DETAIL_KEYS, isVagueAddress, type AddressDetails } from "@/lib/address-details";
import { SavedAddressPicker } from "@/components/delivery/SavedAddressPicker";
import { useCheckoutAddressBook } from "@/components/storefront/checkout/useCheckoutAddressBook";
import { useCheckoutCode } from "@/components/storefront/checkout/useCheckoutCode";
import { useCartPriceRefresh } from "@/components/storefront/checkout/useCartPriceRefresh";
import { CheckoutCodeStep } from "@/components/storefront/checkout/CheckoutCodeStep";
import { clearCheckoutDraft, loadCheckoutDraft, saveCheckoutDraft } from "@/components/storefront/checkout/checkout-draft";
import { Checkbox } from "@/components/ui/checkbox";
import { MapPinPicker } from "@/components/delivery/MapPinPicker";
import { deliveryLocationBody, type DeliveryPin } from "@/lib/maps/location";
import { captureEvent } from "@/lib/posthog";

import { dButtonVariants } from "@/components/ui/button";
const FORM_ID = "checkout-form";

export default function CheckoutPage({ locale }: { locale: string }) {
  const { items, subtotal, sessionId, removeItem, clearCart, updateQty, setPrice } = useCart();
  const supabase = createClient();
  const { profile, updateProfile } = useProfile();
  const { settings, refreshSettings } = useSettings();
  const { t } = useI18n();
  const queryClient = useContext(QueryClientContext);
  usePageTitle(locale, t("Checkout.placeOrder"), true);

  const { user, authKnown } = useStorefrontAuth();
  const [loading, setLoading] = useState(false);
  const [placed, setPlaced] = useState(false);
  const [placedTotal, setPlacedTotal] = useState(0);
  const [placedFee, setPlacedFee] = useState<number | null>(null);
  const [placedDiscount, setPlacedDiscount] = useState(0);
  const [placedGiftPayer, setPlacedGiftPayer] = useState<"sender" | "recipient" | null>(null);
  const [placedPhone, setPlacedPhone] = useState("");
  const [placedItems, setPlacedItems] = useState<CartItem[]>([]);
  const [orderId, setOrderId] = useState("");
  const [orderNumber, setOrderNumber] = useState<number | null>(null);
  const [placedSchedule, setPlacedSchedule] = useState<OrderSchedule>({});
  const [error, setError] = useState("");
  // One Idempotency-Key per order attempt, kept until the server answers, so a retry after a timeout or a
  // double tap cannot place a second order (stock audit AR-13).
  const attemptKey = useRef<string | null>(null);
  const checkoutTracked = useRef(false);
  useEffect(() => {
    if (checkoutTracked.current || items.length === 0) return;
    checkoutTracked.current = true;
    captureEvent("checkout_started", { item_count: items.length, subtotal });
  }, [items.length, subtotal]);
  const formRef = useRef<HTMLFormElement>(null);
  const [couponCode, setCouponCode] = useState("");
  const [couponLoading, setCouponLoading] = useState(false);
  const [couponError, setCouponError] = useState("");
  const [coupon, setCoupon] = useState<any>(null);
  const [draft] = useState(loadCheckoutDraft);
  const [form, setForm] = useState(draft.form);
  // #500: building, entrance, floor, apartment and landmark, sent only for delivery.
  const [details, setDetails] = useState<AddressDetails>(draft.details);
  const [pin, setPin] = useState<DeliveryPin | null>(draft.pin);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  // S10, #508: pickup or delivery, the city and method, and when (a store without methods keeps its old fee rule).
  const deliveryForm = useOrderDelivery(draft);
  const { city, setCity, methodId, setMethodId, isPickup, options: delivery, method: chosenMethod, way, time } = deliveryForm;
  const [deliveryReady, setDeliveryReady] = useState(!delivery.loading);
  useEffect(() => {
    if (!delivery.loading) setDeliveryReady(true);
  }, [delivery.loading]);
  // #287: "send as a gift", when the shop has the module on; a gift is always delivered, never picked up.
  // #913: it starts on when the buyer chose it in the cart; the two switches are one choice (lib/cart/gift-intent).
  const [gift, setGift] = useState<GiftForm>(() => ({ ...EMPTY_GIFT, on: readGiftIntent() }));
  const giftOffered = Boolean(settings.gift?.enabled) && !isPickup;
  const asGift = giftOffered && gift.on;
  const prepaid = giftPrepaid(asGift, gift, settings.gift);
  // #913: the gift's packaging is one more ordinary order line, priced, discounted and counted as the API does.
  const wrap = asGift ? wrapChoice(gift, settings.gift) : null;
  const wrapProductId = settings.gift?.wrap?.product_id ?? null;
  const wrapLineTitle = t("StoreBuy.gift.wrapLine");
  const orderLines = useMemo<CartItem[]>(() => (wrap && wrapProductId
    ? [...items, { product_id: wrapProductId, variant_id: wrap.variant_id, variant_label: wrap.label, slug: "",
        title: wrapLineTitle, price: wrap.price, image: null, quantity: 1 }]
    : items), [items, wrap, wrapProductId, wrapLineTitle]);
  const goodsSubtotal = subtotal + (wrap?.price ?? 0);
  // #588: a customer who is not signed in confirms the number with a WhatsApp code, and that places the order.
  const refusePhone = useCallback(() => setFieldErrors((e) => ({ ...e, customer_phone: t("PasswordLogin.invalidPhone") })), [t]);
  const code = useCheckoutCode(refusePhone);

  // Refresh cart prices from the server; a line it drops is reported, not lost silently (#785).
  useCartPriceRefresh(() => setError(t("Checkout.productNoLongerSold")));

  // #501: saved addresses; picking one fills the city, the address and the details.
  const addressBook = useCheckoutAddressBook(Boolean(user), (a) => {
    if (a.city) { setCity(a.city); setMethodId(""); }
    setForm((f) => ({ ...f, delivery_address: a.address_line }));
    setDetails(Object.fromEntries(ADDRESS_DETAIL_KEYS.map((k) => [k, a[k] ?? ""])) as AddressDetails);
    setPin(a.lat != null && a.lng != null ? { lat: a.lat, lng: a.lng, source: "pin" } : null);
  }, () => !form.delivery_address.trim() && !methodId && !asGift, draft.savedAddressId);

  // #287, #913: a gift goes to someone else, so the buyer's own saved address is not its address. When the gift turns
  // on (here, in the cart before the page opened, or once the shop's settings arrive), a picked saved address is let go
  // with its text, details and map pin; one the buyer picks afterwards stays. The default above is not filled in while it is on.
  const giftWasOn = useRef(false);
  useEffect(() => {
    if (asGift && !giftWasOn.current && addressBook.savedId) {
      addressBook.detach();
      setForm((f) => ({ ...f, delivery_address: "" }));
      setDetails(Object.fromEntries(ADDRESS_DETAIL_KEYS.map((k) => [k, ""])) as AddressDetails);
      setPin(null);
    }
    giftWasOn.current = asGift;
  }, [asGift, addressBook.savedId]);

  // Persist the draft so a language switch or a reload does not lose data. Not after the order: the profile of someone
  // who signed in with it (#588) arrives late and would write the finished draft back.
  useEffect(() => {
    if (!placed) saveCheckoutDraft({ form, ...deliveryForm.draft, details, pin, savedAddressId: addressBook.savedId });
  }, [placed, form, deliveryForm.draft.way, city, methodId, time, details, pin, addressBook.savedId]);

  const verifiedPhone = (profile?.phone ?? "").trim();
  const phoneLocked = Boolean(user && verifiedPhone);
  const effectivePhone = phoneLocked ? verifiedPhone : form.customer_phone;

  // Pre-fill the name from the saved profile; the address comes from the address book (#501).
  // A locked verified phone always mirrors profile.phone.
  useEffect(() => {
    if (!profile) return;
    setForm((f) => ({
      ...f,
      customer_name: f.customer_name || profile.full_name || "",
      customer_phone: profile.phone ? profile.phone : f.customer_phone,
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

    const saved = readStored(PROMO_STORAGE_KEY, isStoredPromo);
    if (saved) {
      setCouponCode(saved.code);
      setCoupon(saved);
    }
  }, []);

  const dropCoupon = () => { setCoupon(null); removeStored(PROMO_STORAGE_KEY); };
  // #776: the discount shows only once it was checked for this exact cart; a change re-checks it, a refusal clears it.
  const couponCheck = useCouponRecheck({
    code: couponCode, applied: Boolean(coupon), subtotal: goodsSubtotal, items: orderLines,
    onFresh: (data) => {
      setCoupon(data);
      writeStored(PROMO_STORAGE_KEY, { code: couponCode.trim(), ...data });
    },
    onRefused: (data) => { dropCoupon(); setCouponError(couponErrorText(t, data, "Checkout.invalidCoupon")); },
  });
  const discountAmount = couponCheck.fresh ? (coupon?.discount_amount ?? 0) : 0;
  const goodsAmt = goodsTotal(goodsSubtotal, discountAmount);
  const deliveryQuote = !deliveryReady
    ? null
    : delivery.hasMethods
      ? (chosenMethod ? feeOf(chosenMethod, goodsAmt) : null)
      : quoteDelivery(goodsSubtotal, {
        delivery_fee_azn: settings.delivery_fee_azn,
        free_delivery_threshold_azn: settings.free_delivery_threshold_azn,
      });
  const total = deliveryQuote !== null ? orderTotal(goodsSubtotal, discountAmount, deliveryQuote.fee) : goodsAmt;

  const applyCoupon = async (code?: string) => {
    const codeToApply = (code ?? couponCode).trim();
    if (!codeToApply) return;
    setCouponError(""); setCouponLoading(true);
    try {
      const res = await apiFetch("/coupons/validate", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code: codeToApply, subtotal: goodsSubtotal, items: couponItems(orderLines) }),
      });
      const data = await res.json();
      if (!res.ok) { setCouponError(couponErrorText(t, data, "Checkout.invalidCoupon")); setCoupon(null); }
      else {
        setCoupon(data);
        setCouponCode(codeToApply);
        couponCheck.markChecked();
        writeStored(PROMO_STORAGE_KEY, { code: codeToApply, ...data });
        toastCouponApplied(t, data.description ?? codeToApply);
      }
    } catch { setCouponError(t("Checkout.couponCheckFailed")); }
    finally { setCouponLoading(false); }
  };

  const focusFirstInvalid = () => {
    window.requestAnimationFrame(() => {
      const target = formRef.current?.querySelector<HTMLElement>('[aria-invalid="true"]');
      if (!target) return;
      target.scrollIntoView?.({ behavior: "smooth", block: "center" });
      target.focus?.({ preventScroll: true });
    });
  };

  const validate = (): boolean => {
    const errors: Record<string, string> = {};
    if (!form.customer_name.trim()) errors.customer_name = t("Checkout.fieldRequired");
    if (!effectivePhone.trim()) {
      errors.customer_phone = t("Checkout.fieldRequired");
    } else if (!phoneLocked && !isValidPhone(formatPhone(effectivePhone))) {
      errors.customer_phone = t("Checkout.invalidPhone");
    }
    if (deliveryForm.asksAddress && !form.delivery_address.trim()) errors.delivery_address = t("Checkout.fieldRequired");
    for (const [field, key] of Object.entries(deliveryForm.missing())) errors[field] = t(key);
    if (asGift) for (const [field, key] of Object.entries(giftErrors(gift))) errors[field] = t(key);
    setFieldErrors(errors);
    if (Object.keys(errors).length > 0) {
      focusFirstInvalid();
      return false;
    }
    return true;
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!validate()) return;
    // Before the first answer, ask directly instead of opening the code step for someone who is signed in.
    const signedIn = authKnown ? user : (await supabase.auth.getUser().catch(() => ({ data: { user: null } }))).data.user;
    if (!signedIn) { setError(""); code.start(formatPhone(form.customer_phone)); return; }
    await placeOrder();
  };

  /** #588: the number is confirmed, so sign in and send the order without a second press. */
  const confirmAndOrder = async (result: Extract<SignInResult, { ok: true }>) => {
    setLoading(true); setError("");
    try {
      await startSession(result, sessionId);
      // A new account gets the name typed here; the name of an existing one stays as it is.
      if (result.isNew) void updateProfile({ full_name: form.customer_name.trim() });
      code.finish();
      // A page the phone reloaded may have lost a choice since the first press (a method switched off, say).
      if (validate()) await placeOrder(true);
    } catch { setError(t("StoreBuy.states.networkError")); }
    finally { setLoading(false); }
  };

  const placeOrder = async (justConfirmed = false) => {
    if (items.length === 0) return;
    setError(""); setLoading(true);
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session?.access_token) {
        if (justConfirmed) setError(t("PasswordLogin.failed"));
        else code.start(formatPhone(form.customer_phone));
        return;
      }

      attemptKey.current ??= crypto.randomUUID();
      const orderAddress = isPickup
        ? (settings.contact?.address?.trim() || chosenMethod?.name || t("Delivery.pickup"))
        : form.delivery_address;
      const { customer_phone: _draftPhone, ...formWithoutPhone } = form;
      const res = await apiFetch("/orders", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Idempotency-Key": attemptKey.current,
        },
        auth: "user",
        body: JSON.stringify({
          items: items.map((i) => ({
            product_id: i.product_id,
            ...(i.variant_id ? { variant_id: i.variant_id } : {}),
            quantity: i.quantity,
          })),
          ...formWithoutPhone,
          ...(phoneLocked || justConfirmed ? {} : { customer_phone: effectivePhone }),
          delivery_address: orderAddress,
          address_details: isPickup ? undefined : addressDetailsBody(details),
          delivery_location: isPickup ? undefined : deliveryLocationBody(pin),
          ...(isPickup ? {} : addressBook.bodyFields(justConfirmed || undefined)),
          coupon_code: coupon ? couponCode : undefined,
          displayed_total: goodsAmt,
          displayed_delivery_fee: deliveryQuote !== null ? deliveryQuote.fee : undefined,
          ...deliveryForm.body(),
          gift: asGift ? giftBody(gift, settings.gift, form.customer_name) : undefined,
        }),
      });
      // The server answered: a 5xx may still be retried with the same key, anything else starts a new attempt.
      if (res.status < 500) attemptKey.current = null;
      const data = await res.json();
      if (!res.ok) {
        if (res.status === 409 && data.error === "total_changed") {
          if (data.prices || data.variant_prices) {
            for (const item of items) {
              const lineKey = cartItemKey(item);
              if (item.variant_id && data.variant_prices) {
                const vPrice = data.variant_prices[item.variant_id];
                if (vPrice === undefined) {
                  removeItem(lineKey);
                } else {
                  setPrice(lineKey, vPrice);
                }
              } else if (data.prices?.[item.product_id] !== undefined) {
                setPrice(lineKey, data.prices[item.product_id]);
              }
            }
          }
          await refreshSettings();
          setError(t("Checkout.totalChanged").replace("{amount}", formatAmount(data.total)));
          return;
        }
        // #913: the shop changed its packaging choices since the page loaded: read them again and ask for a new pick.
        if (res.status === 409 && data.error === "wrap_unavailable") {
          setGift((g) => ({ ...g, wrapVariantId: null }));
          await refreshSettings();
          setError(t("StoreBuy.gift.errors.wrapUnavailable"));
          return;
        }
        // #754 H1: a variant was archived after it went into the cart.
        if (res.status === 409 && data.error === "variant_archived" && typeof data.product_id === "string") {
          removeItem(cartItemKey({ product_id: data.product_id, variant_id: typeof data.variant_id === "string" ? data.variant_id : null }));
          setError(t("Checkout.productNoLongerSold"));
          return;
        }
        // #658: the product was hidden or archived after it went into the cart.
        if (data.error === "product_not_for_sale" && typeof data.product_id === "string") {
          removeItem(data.product_id);
          setError(t("Checkout.productNoLongerSold"));
          return;
        }
        const deliveryProblem = deliveryForm.refusal(data.error);
        if (deliveryProblem) {
          setError(t(deliveryProblem));
          return;
        }
        if (res.status === 429 || data.error === "too_many_pending_orders") {
          setError(t("Checkout.tooManyPendingOrders"));
          return;
        }
        if (data.error === "verified_phone_required") {
          setError(t("Checkout.verifiedPhoneRequired"));
          return;
        }
        setError(orderErrorText(t, data));
        return;
      }
      setOrderId(data.orderId);
      setOrderNumber(typeof data.order_number === "number" ? data.order_number : null);
      setPlacedTotal(data.total ?? total);
      setPlacedSchedule(data);
      setPlacedFee(data.delivery_fee ?? null);
      setPlacedDiscount(discountAmount);
      setPlacedGiftPayer(asGift ? (prepaid ? "sender" : "recipient") : null);
      setGiftIntent(false);
      setPlacedPhone(typeof data.customer_phone === "string" && data.customer_phone ? data.customer_phone : effectivePhone);
      setPlacedItems(orderLines.map((item) => ({ ...item })));
      captureEvent("order_placed", {
        order_id: data.orderId,
        total: data.total ?? total,
        item_count: items.length,
        delivery_type: isPickup ? "pickup" : "delivery",
      });
      setPlaced(true);
      // Stock changed: cached product and home reads are read again on the next visit.
      void queryClient?.invalidateQueries({ queryKey: ["storefront"] });
      clearCart();
      removeStored(PROMO_STORAGE_KEY);
      clearCheckoutDraft();
    } catch { setError(t("StoreBuy.states.networkError")); }
    finally { setLoading(false); }
  };

  if (placed) return (
    <CheckoutSuccess
      locale={locale}
      name={form.customer_name}
      phone={placedPhone || verifiedPhone || form.customer_phone}
      orderId={orderId}
      orderNumber={orderNumber}
      total={placedTotal}
      fee={placedFee}
      discount={placedDiscount}
      items={placedItems}
      isPickup={isPickup}
      when={orderTimeText(placedSchedule, locale, t)}
      giftPayer={placedGiftPayer}
    />
  );

  if (items.length === 0) return (
    <EmptyState
      as="h1"
      icon={ShoppingBag}
      title={t("Checkout.emptyCart")}
      message={error || t("StoreBuy.cart.emptyHint")}
    >
      <Link href={`/${locale}/products`} className={dButtonVariants({ size: "touch", className: "w-full px-6 sm:w-auto" })}>{t("Checkout.viewProducts")}</Link>
    </EmptyState>
  );

  const shownTotal = deliveryQuote === null ? goodsAmt : total;
  const totalLabel = deliveryQuote === null ? t("Checkout.goodsTotal") : t("Checkout.total");
  const submitLabel = `${t("Checkout.placeOrder")} · ${formatAzn(shownTotal)}`;
  const clearError = (key: string) => setFieldErrors((e) => ({ ...e, [key]: "" }));
  const legacyThreshold = settings.delivery_fee_azn !== null && settings.free_delivery_threshold_azn !== null
    ? Number(settings.free_delivery_threshold_azn) : null;
  const freeThreshold = delivery.hasMethods
    ? (chosenMethod?.free_over !== null && chosenMethod?.free_over !== undefined ? Number(chosenMethod.free_over) : null)
    : legacyThreshold;
  const freeProgressAmount = delivery.hasMethods ? goodsAmt : goodsSubtotal;

  return (
    <div className="bg-muted pb-44 md:pb-32 lg:bg-background lg:pb-0">
      <div className="mx-auto w-full max-w-[1180px] px-4 py-5 sm:px-6 sm:py-8 lg:px-8 lg:py-10">
        <h1 className="mb-4 text-[26px] font-semibold tracking-tight text-ink sm:text-3xl lg:text-4xl">{t("Checkout.placeOrder")}</h1>
        <CheckoutSteps current={2} />
        <form
          ref={formRef}
          id={FORM_ID}
          noValidate
          onSubmit={handleSubmit}
          className="grid grid-cols-1 items-start gap-3 sm:gap-4 lg:grid-cols-[minmax(0,1fr)_400px] lg:gap-14"
        >
          <div className="order-2 min-w-0 flex flex-col gap-3 sm:gap-4 lg:order-1 lg:gap-10">
            <CheckoutSection step={1} title={t("StoreBuy.checkout.contactTitle")} hint={t("StoreBuy.checkout.contactHint")}>
              {authKnown && !user && (
                <p className="d-fade rounded-xl bg-muted px-4 py-3 text-sm leading-relaxed text-text-2 lg:bg-secondary">
                  {t("CheckoutCode.hint")}
                </p>
              )}
              <div className="grid gap-4 sm:grid-cols-2">
                <Field id="checkout-name" label={t("Checkout.nameLabel")} required error={fieldErrors.customer_name}>
                  <Input size="touch" className="rounded-[10px]" autoComplete="name" value={form.customer_name} maxLength={100}
                    placeholder={t("Checkout.namePlaceholder")}
                    onChange={(e) => { setForm((f) => ({ ...f, customer_name: e.target.value })); clearError("customer_name"); }} />
                </Field>
                <Field
                  id="checkout-phone"
                  label={t("Checkout.phoneLabel")}
                  required
                  hint={phoneLocked ? t("Checkout.verifiedPhoneHint") : undefined}
                  error={fieldErrors.customer_phone}
                >
                  <Input
                    size="touch"
                    className={cn("rounded-[10px]", phoneLocked && "bg-muted text-muted-foreground cursor-default")}
                    type="tel"
                    inputMode="tel"
                    autoComplete="tel"
                    value={phoneLocked ? verifiedPhone : form.customer_phone}
                    maxLength={25}
                    readOnly={phoneLocked}
                    placeholder={t("Checkout.phonePlaceholder")}
                    onChange={(e) => {
                      if (phoneLocked) return;
                      setForm((f) => ({ ...f, customer_phone: e.target.value }));
                      clearError("customer_phone");
                    }}
                  />
                </Field>
              </div>
            </CheckoutSection>

            <CheckoutSection step={2} title={t("StoreBuy.checkout.deliveryTitle")}>
              {!deliveryReady ? (
                <div aria-busy="true" data-testid="delivery-section-skeleton" className="space-y-5">
                  <div className="space-y-2">
                    <Skeleton className="h-4 w-48 rounded-md" />
                    <div className="grid gap-2 sm:grid-cols-2">
                      <Skeleton className="h-[52px] rounded-xl" />
                      <Skeleton className="h-[52px] rounded-xl" />
                    </div>
                  </div>
                  <div className="space-y-1.5">
                    <Skeleton className="h-4 w-32 rounded-md" />
                    <Skeleton className="h-11 max-w-md rounded-[10px]" />
                  </div>
                  <div className="space-y-1.5">
                    <Skeleton className="h-4 w-36 rounded-md" />
                    <Skeleton className="h-12 w-full rounded-[10px]" />
                  </div>
                </div>
              ) : (
                <>
              {deliveryForm.asksWay && (
                <DeliveryKindPicker value={way} error={fieldErrors.delivery_way}
                  onChange={(w) => { deliveryForm.setWay(w); setFieldErrors((e) => ({ ...e, delivery_way: "", city: "", delivery_method: "", delivery_address: "" })); }} />
              )}
              {way !== "" && !deliveryForm.onlyPickup && <DeliveryPicker
                withoutCity={isPickup}
                options={delivery}
                city={city}
                methodId={methodId}
                goods={goodsAmt}
                onCityChange={(c) => { setCity(c); setMethodId(""); addressBook.detach(); setPin(null); setFieldErrors((e) => ({ ...e, city: "", delivery_method: "" })); }}
                onMethodChange={(m) => { setMethodId(m); setFieldErrors((e) => ({ ...e, delivery_method: "", delivery_address: "" })); }}
                cityError={fieldErrors.city}
                methodError={fieldErrors.delivery_method}
              />}
              {isPickup && (
                <Notice tone="info" role={undefined} className="d-rise rounded-xl px-4 py-3.5 leading-relaxed">
                  <span className="font-medium text-ink">{t("Delivery.pickup")}</span>
                  {settings.contact?.address?.trim() ? ` · ${settings.contact.address.trim()}` : null}
                </Notice>
              )}
              {deliveryForm.asksAddress && (
                <>
                <SavedAddressPicker addresses={addressBook.addresses} value={addressBook.savedId} onChange={addressBook.pick} />
                <Field id="checkout-address" label={t(asGift ? "StoreBuy.gift.addressLabel" : "Checkout.addressLabel")} required error={fieldErrors.delivery_address}
                  hint={isVagueAddress(form.delivery_address, Boolean(pin)) ? t("Delivery.addressVague") : undefined}>
                  <Input size="touch" className="rounded-[10px]" autoComplete="street-address" value={form.delivery_address} maxLength={250}
                    placeholder={t("Checkout.addressPlaceholder")}
                    onChange={(e) => { const next = e.target.value; setForm((f) => ({ ...f, delivery_address: next })); addressBook.detach(); if (!next.trim()) setPin(null); clearError("delivery_address"); }} />
                </Field>
                </>
              )}
              {deliveryForm.asksAddress && (
                <MapPinPicker idPrefix="checkout" value={pin} city={city} onChange={(p) => { setPin(p); addressBook.detach(); }}
                  onAddressSuggested={(text) => setForm((f) => (f.delivery_address.trim() ? f : { ...f, delivery_address: text.slice(0, 250) }))}
                  onAddressPicked={(text) => {
                    const next = applyPickedPlace(form.delivery_address, details, text);
                    setForm((f) => ({ ...f, delivery_address: next.address }));
                    setDetails(next.details);
                    clearError("delivery_address");
                  }} />
              )}
              {deliveryForm.asksAddress && <AddressDetailsFields idPrefix="checkout" size="touch" value={details} onChange={(d) => { setDetails(d); addressBook.detach(); }} />}
              {deliveryForm.asksAddress && authKnown && !addressBook.savedId && (
                <div className="flex flex-col gap-2">
                  <Checkbox label={t("AddressBook.saveThis")} checked={addressBook.saveNew} onChange={(e) => addressBook.setSaveNew(e.target.checked)} />
                  {user && addressBook.saveNew && (
                    <Field id="checkout-address-label" label={t("AddressBook.labelLabel")}>
                      <Input size="touch" className="rounded-[10px]" value={addressBook.label} maxLength={40}
                        placeholder={t("AddressBook.labelPlaceholder")} onChange={(e) => addressBook.setLabel(e.target.value)} />
                    </Field>
                  )}
                </div>
              )}
              {chosenMethod && (
                <DeliveryTimePicker value={time} days={deliveryForm.days} error={fieldErrors.delivery_time}
                  asapWindow={formatDeliveryWindow(chosenMethod.promised_from, chosenMethod.promised_to, locale)}
                  onChange={(v) => { deliveryForm.setTime(v); clearError("delivery_time"); }} />
              )}
                </>
              )}
            </CheckoutSection>

            {giftOffered && (
              <CheckoutSection step={3} title={t("StoreBuy.gift.title")}>
                <CheckoutGiftBlock value={gift} recipientCanPay={Boolean(settings.gift?.recipient_can_pay)} wrap={settings.gift?.wrap ?? null}
                  buyerName={form.customer_name} errors={fieldErrors}
                  onChange={(next) => {
                    if (next.on !== gift.on) setGiftIntent(next.on);
                    setGift(next);
                    setFieldErrors((e) => ({ ...e, gift_recipient_name: "", gift_recipient_phone: "" }));
                  }} />
              </CheckoutSection>
            )}

            <CheckoutSection step={giftOffered ? 4 : 3} title={t("StoreBuy.checkout.paymentTitle")}>
              <div className="flex items-center gap-3.5 rounded-xl border border-ink p-4 shadow-[inset_0_0_0_1px_hsl(var(--foreground))]">
                <span aria-hidden="true" className="size-5 shrink-0 rounded-full border-[6px] border-primary" />
                <span className="flex flex-col gap-0.5">
                  <span className="text-[15px] font-medium text-ink">
                    {t(prepaid ? "StoreBuy.gift.paySenderTitle" : "StoreBuy.checkout.payOnDelivery")}
                  </span>
                  <span className="text-[13px] text-muted-foreground">
                    {t(!asGift ? "Checkout.cashPayment" : prepaid ? "StoreBuy.gift.paySenderHint" : "StoreBuy.gift.payRecipientHint")}
                  </span>
                </span>
              </div>
              <Field id="checkout-notes" label={t("Checkout.notesLabel")}>
                <Textarea size="touch" className="rounded-[10px] resize-none" rows={2} maxLength={500} value={form.notes}
                  placeholder={t("Checkout.notesPlaceholder")}
                  onChange={(e) => setForm((f) => ({ ...f, notes: e.target.value }))} />
              </Field>
            </CheckoutSection>

            {error && (
              <div role="alert" className="d-rise rounded-xl bg-destructive/10 px-4 py-3 text-sm font-medium text-destructive">{error}</div>
            )}
          </div>

          <div className="order-1 min-w-0 lg:order-2 lg:sticky lg:top-24">
            <CheckoutSummary
              items={items}
              onRemove={removeItem}
              onUpdateQty={updateQty}
              subtotal={subtotal}
              wrapLine={wrap ? { label: `${t("StoreBuy.gift.wrapLine")} · ${wrap.label}`, amount: wrap.price } : null}
              discount={coupon && couponCheck.fresh ? discountAmount : null}
              deliveryValue={
                !deliveryReady ? (
                  <span aria-busy="true" data-testid="delivery-fee-skeleton" className="inline-block align-middle">
                    <Skeleton className="ml-auto h-4 w-24 rounded-md" />
                  </span>
                ) : deliveryQuote === null ? (
                  <span className="text-muted-foreground">{t(delivery.hasMethods ? "Delivery.chooseMethod" : "Checkout.deliveryToldAtConfirmation")}</span>
                ) : deliveryQuote.fee === 0 ? (
                  <span key="free" className="d-pop inline-block font-medium text-success">{t("Checkout.free")}</span>
                ) : (
                  <span key={deliveryQuote.fee} className="d-pop inline-block text-ink">{formatAzn(deliveryQuote.fee)}</span>
                )
              }
              totalLabel={totalLabel}
              totalAmount={shownTotal}
              progress={freeThreshold !== null && freeThreshold > 0
                ? <FreeDeliveryBar amount={freeProgressAmount} threshold={freeThreshold} className="bg-background lg:bg-background" />
                : null}
              coupon={
                <CheckoutCoupon
                  applied={Boolean(coupon)}
                  code={couponCode}
                  discount={discountAmount}
                  error={couponError}
                  loading={couponLoading}
                  onCodeChange={setCouponCode}
                  onApply={() => applyCoupon()}
                  onRemove={() => { setCoupon(null); setCouponCode(""); removeStored(PROMO_STORAGE_KEY); }}
                />
              }
              footnote={deliveryReady && deliveryQuote === null && !delivery.hasMethods
                ? <p className="text-[13px] leading-relaxed text-muted-foreground">{t("Checkout.deliveryExplanation")}</p>
                : null}
              submit={
                <div className="flex flex-col gap-2.5">
                  <CheckoutSubmit loading={loading} label={submitLabel} />
                  <p className="text-center text-[13px] leading-relaxed text-muted-foreground">{t("StoreBuy.checkout.confirmNote")}</p>
                </div>
              }
            />
          </div>
        </form>
      </div>

      <CheckoutPayBar
        onPress={() => formRef.current?.requestSubmit()}
        loading={loading}
        label={t("Checkout.placeOrder")}
        totalLabel={totalLabel}
        totalAmount={shownTotal}
        note={t(prepaid ? "StoreBuy.gift.paySenderTitle" : "StoreBuy.checkout.payOnDeliveryShort")}
      />

      <CheckoutCodeStep
        code={code}
        open={code.open && authKnown && (!user || loading)}
        ready={!delivery.loading}
        shopPhone={settings.contact?.phone?.trim() ?? ""}
        onChangePhone={() => {
          code.close();
          // After the dialog has given the focus back.
          window.setTimeout(() => document.getElementById("checkout-phone")?.focus(), 0);
        }}
        onVerified={confirmAndOrder}
      />
    </div>
  );
}
