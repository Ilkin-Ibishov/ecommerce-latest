import { useEffect, useState } from "react";
import { orderNo } from "@workspace/common";
import { Link } from "wouter";
import { cartItemKey, type CartItem } from "@/lib/cart/validation";
import { useI18n } from "@/lib/i18n/context";
import { formatAmount, formatAzn } from "@/lib/format-money";
import { cn } from "@/lib/utils";
import CheckoutSteps from "@/components/storefront/CheckoutSteps";

import { dButtonVariants } from "@/components/ui/button";
interface CheckoutSuccessProps {
  locale: string;
  name: string;
  phone: string;
  orderId: string;
  /** #715: the store's running number ("1001"); null from an API that does not send it yet. */
  orderNumber?: number | null;
  total: number;
  /** Delivery fee the server charged, or null when it is told at confirmation. */
  fee: number | null;
  /** Snapshot of the items ordered, captured before clearing the cart. */
  items?: CartItem[];
  /** #508: the customer collects the order, so no courier calls or comes. */
  isPickup?: boolean;
  /** #506, #508: the day or the dates the order was saved with. */
  when?: string | null;
  /** #820: who pays for a gift order; null for an ordinary order. */
  giftPayer?: "sender" | "recipient" | null;
}

const NEXT_STEPS = ["received", "confirm", "courier", "delivered"] as const;

/**
 * "Order received" screen (MShopSuccess board): a check that draws itself, the order chips, what happens
 * next as a short timeline, and two ways on. With reduced motion the check is simply there.
 */
export function CheckoutSuccess({ locale, name, phone, orderId, orderNumber = null, total, fee, items = [], isPickup = false, when = null, giftPayer = null }: CheckoutSuccessProps) {
  const { t } = useI18n();
  const [drawn, setDrawn] = useState(false);

  useEffect(() => {
    const id = window.requestAnimationFrame(() => setDrawn(true));
    return () => window.cancelAnimationFrame(id);
  }, []);

  const shortId = orderNo({ id: orderId, order_number: orderNumber });
  const trackHref = orderId ? `/${locale}/orders/${orderId.slice(0, 8)}` : `/${locale}/profile`;
  const steps = isPickup ? NEXT_STEPS.slice(0, 2) : NEXT_STEPS;
  const totalQty = items.reduce((sum, item) => sum + item.quantity, 0);
  const paymentParagraph = giftPayer === "sender"
    ? t("StoreBuy.gift.paySenderHint")
    : giftPayer === "recipient"
      ? t("StoreBuy.gift.payRecipientHint")
      : t(isPickup ? "DeliveryTime.payAtPickup" : fee === null ? "Checkout.courierWillCallGoods" : "Checkout.courierWillCall")
          .replace("{phone}", phone)
          .replace("{amount}", formatAmount(total));
  // A gift whose delivery fee is not known yet: the total is only the goods, and the page says the fee comes later.
  const giftFeeLater = giftPayer !== null && fee === null;
  const amountChip = giftFeeLater || giftPayer === "sender"
    ? `${t(giftFeeLater ? "Checkout.goodsTotal" : "StoreBuy.gift.paySenderTitle")}: ${formatAzn(total)}`
    : t("StoreBuy.checkout.payOnDeliveryChip").replace("{amount}", formatAmount(total));

  return (
    <div className="bg-muted">
      <div className="mx-auto flex max-w-xl flex-col gap-3 px-4 py-6 sm:px-6 sm:py-12">
        <div className="rounded-2xl bg-background px-5 py-7 sm:px-8 sm:py-9">
          <CheckoutSteps current={3} />
          <span
            className="d-pop flex size-14 items-center justify-center rounded-full bg-success/15 text-success"
            aria-hidden="true"
          >
            <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
              <path
                d="M5 12l5 5 9-10"
                pathLength={1}
                strokeDasharray={1}
                className="transition-[stroke-dashoffset] delay-150 duration-[400ms] ease-d motion-reduce:transition-none"
                style={{ strokeDashoffset: drawn ? 0 : 1 }}
              />
            </svg>
          </span>
          <h1 className="mt-4 text-[26px] font-bold leading-tight tracking-tight text-ink sm:text-3xl">
            {t("Checkout.orderAccepted")}
          </h1>
          <p className="mt-2 text-[15px] leading-relaxed text-muted-foreground">
            {t("Checkout.thankYou").replace("{name}", name)}
          </p>
          <p className="mt-1 text-[15px] leading-relaxed text-muted-foreground">
            {paymentParagraph}{giftFeeLater && ` ${t("Checkout.deliveryExplanation")}`}
          </p>
          <div className="mt-4 flex flex-wrap gap-1.5 text-[13px] text-ink">
            <span className="rounded-full bg-secondary px-3 py-1.5">
              {t("Checkout.orderId")} <span className="font-mono font-semibold">#{shortId}</span>
            </span>
            {when && <span className="rounded-full bg-secondary px-3 py-1.5">{t("DeliveryTime.when")}: <span className="font-semibold">{when}</span></span>}
            {!isPickup && (
              <span className="tabular rounded-full bg-secondary px-3 py-1.5">
                {amountChip}
              </span>
            )}
          </div>
        </div>

        <section aria-labelledby="checkout-next" className="d-rise rounded-2xl bg-background px-5 pb-2 pt-5 sm:px-8" style={{ "--i": 2 } as React.CSSProperties}>
          <h2 id="checkout-next" className="mb-4 text-base font-semibold text-ink">{t("StoreBuy.checkout.nextTitle")}</h2>
          <ol>
            {steps.map((key, i) => {
              const done = i === 0;
              const current = i === 1;
              const stepHint = key === "delivered" && giftPayer === "sender"
                ? t("StoreBuy.checkout.next.deliveredPrepaidHint")
                : key === "delivered" && giftPayer === "recipient"
                  ? t("StoreBuy.gift.payRecipientHint")
                  : t(`StoreBuy.checkout.next.${key}Hint`);
              return (
                <li key={key} className="grid min-h-[58px] grid-cols-[24px_1fr] gap-3" aria-current={current ? "step" : undefined}>
                  <span className="flex flex-col items-center" aria-hidden="true">
                    <span className={cn("mt-1 size-3.5 rounded-full border-2", done ? "border-ink bg-ink" : current ? "border-ink bg-background" : "border-input bg-background")} />
                    {i < steps.length - 1 && <span className={cn("w-0.5 flex-1", done ? "bg-primary" : "bg-border")} />}
                  </span>
                  <span className="flex flex-col gap-0.5 pb-3">
                    <span className={cn("text-[15px]", current ? "font-bold text-ink" : done ? "font-medium text-ink" : "font-medium text-muted-foreground")}>
                      {t(`StoreBuy.checkout.next.${key}`)}
                    </span>
                    <span className="text-[13px] text-muted-foreground">{stepHint}</span>
                  </span>
                </li>
              );
            })}
          </ol>
        </section>

        {items.length > 0 && (
          <section aria-labelledby="checkout-items" className="d-rise rounded-2xl bg-background px-5 py-5 sm:px-8" style={{ "--i": 3 } as React.CSSProperties}>
            <h2 id="checkout-items" className="mb-3 flex items-baseline justify-between gap-3 text-base font-semibold text-ink">
              <span>{t("OrderTracking.orderItems")}</span>
              <span className="tabular text-[13px] font-normal text-muted-foreground">
                {t("StoreBuy.account.itemsCount").replace("{count}", String(totalQty))}
              </span>
            </h2>
            <ul className="divide-y divide-border">
              {items.map((item) => (
                <li key={cartItemKey(item)} className="flex items-baseline justify-between gap-3 py-2.5 text-sm">
                  <span className="min-w-0 text-ink">
                    {item.title}
                    {item.variant_label ? <span className="text-muted-foreground"> · {item.variant_label}</span> : null}{" "}
                    <span className="tabular text-muted-foreground">×{item.quantity}</span>
                  </span>
                  <span className="tabular shrink-0 font-medium text-ink">
                    {formatAzn(item.price * item.quantity)}
                  </span>
                </li>
              ))}
            </ul>
          </section>
        )}

        <div className="d-rise flex flex-col gap-2 pt-2 sm:flex-row" style={{ "--i": 4 } as React.CSSProperties}>
          <Link href={trackHref} className={cn(dButtonVariants({ size: "touch", className: "w-full px-6 sm:w-auto" }), "sm:flex-1")}>
            {t("Checkout.trackOrder")}
          </Link>
          <Link href={`/${locale}`} className={cn(dButtonVariants({ variant: "outline", size: "touch", className: "w-full px-6 font-semibold sm:w-auto" }), "sm:flex-1")}>
            {t("Checkout.continueShopping")}
          </Link>
        </div>
      </div>
    </div>
  );
}
