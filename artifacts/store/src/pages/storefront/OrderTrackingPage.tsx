import { usePageTitle } from "@/lib/usePageTitle";
import { useEffect, useState, useCallback } from "react";
import { Link } from "wouter";
import { dateLocaleFor } from "@/lib/format-date";
import { useI18n } from "@/lib/i18n/context";
import { apiUrl } from "@/lib/api";
import { userFetch } from "@/lib/user-fetch";
import { StatusStepper } from "@/components/storefront/order/StatusStepper";
import { OrderTrackSkeleton } from "@/components/storefront/order/OrderTrackSkeleton";
import { OrderDetailsCard, type TrackedOrderItem } from "@/components/storefront/order/OrderDetailsCard";
import { EmptyState } from "@/components/ui/empty-state";
import { useDelayedFlag } from "@/lib/hooks/useDelayedFlag";
import { cn } from "@/lib/utils";
import { Check, LogIn, RotateCw, SearchX, WifiOff, X } from "lucide-react";
import type { OrderSchedule } from "@/lib/delivery-time";
import type { StatusHistoryEntry } from "@/lib/order-tracking/deriveStepStates";

import { dButtonVariants } from "@/components/ui/button";
import { orderAmountChip } from "@/lib/checkout-gift";
import { orderNo } from "@workspace/common";
interface OrderTrackingPageProps {
  locale: string;
  shortId: string;
}

interface OrderItem extends TrackedOrderItem {
  product_id: string | null;
  product_price_snapshot: number;
}

interface OrderData extends OrderSchedule {
  id: string;
  /** #715: the store's running number, shown as "#1001". */
  order_number?: number | null;
  status: string;
  customer_name: string;
  customer_phone: string;
  delivery_address: string;
  /** #500: null for an order placed without details. */
  address_details?: Partial<Record<"building" | "entrance" | "floor" | "apartment" | "landmark", string | null>> | null;
  total_azn: number;
  discount_azn: number;
  delivery_fee_azn?: number | null;
  created_at: string;
  order_items: OrderItem[];
  status_history: StatusHistoryEntry[];
  is_pickup?: boolean;
  delivery_method_name?: string | null;
  gift_payer?: "sender" | "recipient" | null;
}

/** Headline per order status (OrderTrack board): says where the order is in plain words. */
const STATUS_HEADLINE: Record<string, string> = {
  pending: "StoreBuy.track.head.pending",
  phone_verified: "StoreBuy.track.head.confirmed",
  preparing: "StoreBuy.track.head.preparing",
  ready_for_dispatch: "StoreBuy.track.head.ready",
  shipped: "StoreBuy.track.head.shipped",
  delivery_failed: "StoreBuy.track.head.failed",
  delivered: "StoreBuy.track.head.delivered",
  cancelled: "StoreBuy.track.head.cancelled",
  refused_at_delivery: "StoreBuy.track.head.refused",
};

function formatDate(dateStr: string, locale: string): string {
  const dateLocale = dateLocaleFor(locale);
  const date = new Date(dateStr);
  return date.toLocaleDateString(dateLocale, {
    year: "numeric",
    month: "long",
    day: "numeric",
  });
}

function getDeliveryMessage(
  status: string,
  history: StatusHistoryEntry[],
  locale: string,
  t: (key: string) => string,
): string | null {
  switch (status) {
    case "shipped":
      return t("OrderTracking.estimatedDelivery");
    case "ready_for_dispatch":
      return t("OrderTracking.readyMessage");
    case "delivered": {
      const deliveredEntry = history.find((h) => h.new_status === "delivered");
      if (deliveredEntry) {
        const dateLocale = dateLocaleFor(locale);
        const date = new Date(deliveredEntry.changed_at);
        const formatted = date.toLocaleDateString(dateLocale, {
          year: "numeric",
          month: "long",
          day: "numeric",
          hour: "2-digit",
          minute: "2-digit",
        });
        return `${t("OrderTracking.deliveredAt")} ${formatted}`;
      }
      return t("OrderTracking.delivered");
    }
    case "cancelled":
    case "refused_at_delivery":
      return null;
    default:
      return t("OrderTracking.processingOrder");
  }
}

export default function OrderTrackingPage({ locale, shortId }: OrderTrackingPageProps) {
  const { t } = useI18n();
  usePageTitle(locale, t("OrderTracking.orderTracking"), true);
  const [order, setOrder] = useState<OrderData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<{ type: "auth" | "not_found" | "network" } | null>(null);
  const showSkeleton = useDelayedFlag(loading);

  const fetchOrder = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await userFetch(apiUrl(`/profile/orders/${shortId}`));
      if (res.status === 401) {
        setError({ type: "auth" });
        return;
      }
      if (res.status === 404) {
        setError({ type: "not_found" });
        return;
      }
      if (!res.ok) {
        setError({ type: "network" });
        return;
      }
      const data: OrderData = await res.json();
      setOrder(data);
    } catch {
      setError({ type: "network" });
    } finally {
      setLoading(false);
    }
  }, [shortId]);

  useEffect(() => {
    fetchOrder();
  }, [fetchOrder]);

  const backLink = (
    <Link href={`/${locale}/profile`} className={dButtonVariants({ variant: "outline", size: "touch", className: "w-full px-6 font-semibold sm:w-auto" })}>
      {t("OrderTracking.backToProfile")}
    </Link>
  );

  // Loading state: the skeleton shows only if loading takes longer than 300 ms.
  if (loading) {
    return <div className="min-h-[60vh] bg-muted">{showSkeleton && <OrderTrackSkeleton />}</div>;
  }

  if (error?.type === "auth") {
    return (
      <EmptyState as="h1" icon={LogIn} title={t("OrderTracking.orderTracking")} message={t("OrderTracking.signInRequired")}>
        {backLink}
      </EmptyState>
    );
  }

  if (error?.type === "not_found") {
    return (
      <EmptyState as="h1" icon={SearchX} title={t("OrderTracking.orderNotFound")} message={t("StoreBuy.track.notFoundHint")}>
        {backLink}
      </EmptyState>
    );
  }

  if (error?.type === "network") {
    return (
      <EmptyState as="h1" icon={WifiOff} title={t("OrderTracking.orderTracking")} message={t("OrderTracking.networkError")} role="alert">
        <button type="button" onClick={fetchOrder} className={dButtonVariants({ size: "touch", className: "w-full px-6 sm:w-auto" })}>
          <RotateCw size={16} aria-hidden="true" />
          {t("OrderTracking.retry")}
        </button>
        {backLink}
      </EmptyState>
    );
  }

  // No order data (shouldn't happen, but guard)
  if (!order) return null;

  const deliveryMessage = getDeliveryMessage(order.status, order.status_history, locale, t);
  const failed = order.status === "cancelled" || order.status === "refused_at_delivery";
  const feeKnown = order.delivery_fee_azn !== null && order.delivery_fee_azn !== undefined;

  return (
    <div className="bg-muted">
      <div className="mx-auto flex w-full max-w-[760px] flex-col gap-3 px-4 py-6 sm:gap-4 sm:px-6 sm:py-10">
        <section className="d-rise flex flex-col gap-3 rounded-2xl bg-background p-6 sm:p-8">
          <span
            aria-hidden="true"
            className={cn(
              "d-pop flex size-12 items-center justify-center rounded-full",
              failed ? "bg-destructive/10 text-destructive" : "bg-success/15 text-success",
            )}
          >
            {failed ? <X size={24} strokeWidth={2.5} /> : <Check size={24} strokeWidth={2.5} />}
          </span>
          <p className="text-sm font-medium text-muted-foreground">
            {t("OrderTracking.orderTracking")} · <span className="font-mono">#{orderNo(order)}</span>
          </p>
          <h1 className="text-[26px] font-bold leading-tight tracking-tight text-ink sm:text-3xl">
            {t(STATUS_HEADLINE[order.status] ?? STATUS_HEADLINE.pending)}
          </h1>
          {deliveryMessage && <p className="text-base leading-relaxed text-muted-foreground">{deliveryMessage}</p>}
          <div className="flex flex-wrap gap-2 pt-1 text-sm text-ink">
            <span className="rounded-full bg-secondary px-3 py-1.5">{formatDate(order.created_at, locale)}</span>
            <span className="tabular rounded-full bg-secondary px-3 py-1.5">
              {orderAmountChip(t, { giftPayer: order.gift_payer, feeKnown, total: order.total_azn })}
            </span>
          </div>
        </section>

        <section aria-labelledby="track-progress" className="d-rise rounded-2xl bg-background px-6 pb-3 pt-6 sm:px-8 sm:pt-7" style={{ "--i": 1 } as React.CSSProperties}>
          <h2 id="track-progress" className="mb-4 text-lg font-bold text-ink">{t("StoreBuy.track.progressTitle")}</h2>
          <StatusStepper status={order.status} history={order.status_history} locale={locale} isPickup={order.is_pickup === true} />
        </section>

        <OrderDetailsCard order={order} feeKnown={feeKnown} />

        <div className="d-rise flex flex-col gap-2 pt-1 sm:flex-row" style={{ "--i": 3 } as React.CSSProperties}>
          <Link href={`/${locale}`} className={dButtonVariants({ size: "touch", className: "w-full px-6 sm:w-auto" })}>{t("Checkout.continueShopping")}</Link>
          {backLink}
        </div>
      </div>
    </div>
  );
}
