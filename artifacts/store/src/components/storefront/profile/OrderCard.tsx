import { useEffect, useId, useRef, useState } from "react";
import { Link } from "wouter";
import { ChevronDown, Check, RotateCcw } from "lucide-react";
import { apiFetch } from "@/lib/api-client";
import { useCart } from "@/lib/cart/context";
import { formatDisplayDate } from "@/lib/az-dates";
import { orderTimeText } from "@/lib/delivery-time";
import { formatAzn } from "@/lib/format-money";
import { useI18n } from "@/lib/i18n/context";
import { toast } from "@/hooks/use-toast";
import { cn } from "@/lib/utils";
import { OrderProgressBars } from "./OrderProgressBars";
import { orderNo } from "@workspace/common";

/** Status label keys, shared with the tracking page. */
const STATUS_LABEL_KEYS: Record<string, string> = {
  pending: "OrderTracking.stepPending",
  phone_verified: "OrderTracking.stepVerified",
  preparing: "OrderTracking.stepVerified",
  ready_for_dispatch: "OrderTracking.stepReady",
  shipped: "OrderTracking.stepShipped",
  delivery_failed: "StoreBuy.track.head.failed",
  delivered: "OrderTracking.stepDelivered",
  refused_at_delivery: "OrderTracking.statusRefusedAtDelivery",
  cancelled: "OrderTracking.statusCancelled",
};

/**
 * One order in the account (Account + MShopAccount boards): number and date, item count and total, the
 * status in words, four progress bars, then "Track" and "Order again". "Details" folds open the lines,
 * address and note.
 */
export function OrderCard({ order, locale, index = 0 }: { order: any; locale: string; index?: number }) {
  const [expanded, setExpanded] = useState(false);
  const [added, setAdded] = useState(false);
  const [reordering, setReordering] = useState(false);
  const addedTimer = useRef<number | null>(null);
  const detailsId = useId();
  const { addItem } = useCart();
  const { t } = useI18n();

  useEffect(() => () => { if (addedTimer.current !== null) window.clearTimeout(addedTimer.current); }, []);

  const status: string = order.status;
  const failed = status === "refused_at_delivery" || status === "cancelled";
  const statusText = STATUS_LABEL_KEYS[status] ? t(STATUS_LABEL_KEYS[status]) : status;
  const lines: any[] = order.order_items ?? [];
  const itemCount = lines.reduce((n, i) => n + Number(i.quantity || 0), 0);
  const created = formatDisplayDate(order.created_at, locale);
  const when = orderTimeText(order, locale, t);

  const handleReorder = async (e: React.MouseEvent) => {
    e.stopPropagation();
    if (reordering) return;

    const orderItems = order.order_items ?? [];
    const missingIds = [
      ...new Set(
        orderItems
          .filter((item: any) => !(item.product_slug ?? item.slug ?? item.products?.slug) && typeof item.product_id === "string" && item.product_id)
          .map((item: any) => item.product_id as string),
      ),
    ];

    let slugMap: Record<string, { slug?: string; price?: number }> = {};
    // A failed lookup skips lines too, but must not claim they are no longer sold.
    let lookedUp = missingIds.length === 0;
    if (missingIds.length > 0) {
      setReordering(true);
      try {
        const res = await apiFetch("/products/prices", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ product_ids: missingIds }),
        });
        if (res.ok) { slugMap = await res.json(); lookedUp = true; }
      } catch { /* non-blocking: items without a resolved slug are skipped safely */ }
      finally { setReordering(false); }
    }

    let addedAny = false;
    let skipped = 0;
    for (const item of orderItems) {
      const resolved = item.product_id ? slugMap[item.product_id] as { slug?: string; price?: number; variants?: Record<string, { price?: number }> } | undefined : undefined;
      const slug = item.product_slug ?? item.slug ?? item.products?.slug ?? resolved?.slug;
      // H3: skip archived/removed variants instead of falling back to the default variant price.
      if (item.variant_id && resolved?.variants && resolved.variants[item.variant_id] === undefined) { skipped++; continue; }
      const variantPrice = item.variant_id ? resolved?.variants?.[item.variant_id]?.price : undefined;
      const price = Number(variantPrice ?? resolved?.price ?? item.product_price_snapshot);
      if (typeof slug !== "string" || !slug || !item.product_id || !Number.isFinite(price) || price <= 0) { skipped++; continue; }
      const variantLabel = item.variant_title_snapshot && item.variant_title_snapshot !== item.product_title_snapshot
        ? item.variant_title_snapshot
        : null;
      if (addItem({
        product_id: item.product_id,
        ...(item.variant_id ? { variant_id: item.variant_id } : {}),
        ...(variantLabel ? { variant_label: variantLabel } : {}),
        slug,
        title: item.product_title_snapshot,
        price,
        image: null,
      }, item.quantity)) {
        addedAny = true;
      }
    }

    if (skipped > 0 && lookedUp) toast({ description: t("Toast.cartItemsRemoved"), variant: "destructive" });
    if (addedAny) {
      setAdded(true);
      if (addedTimer.current !== null) window.clearTimeout(addedTimer.current);
      addedTimer.current = window.setTimeout(() => setAdded(false), 2000);
    }
  };

  const outlineBtn =
    "d-press inline-flex h-11 items-center justify-center gap-1.5 whitespace-nowrap rounded-[10px] border border-input bg-background px-3.5 " +
    "text-sm font-medium text-ink hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:h-10";

  return (
    <article
      className="d-rise flex flex-col gap-3.5 rounded-2xl border border-border bg-background p-4 sm:rounded-none sm:border-0 sm:border-b sm:border-border sm:px-0 sm:py-5"
      style={{ "--i": index } as React.CSSProperties}
    >
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <div className="flex min-w-0 flex-col gap-0.5">
          <h3 className="text-[15px] font-semibold text-ink sm:text-base">
            <span className="font-mono">#{orderNo(order)}</span> · {created}
          </h3>
          <span className="tabular text-sm text-muted-foreground">
            {t("StoreBuy.account.itemsCount").replace("{count}", String(itemCount))} · {formatAzn(order.total_azn)}
          </span>
          {when && (
            <span className="text-sm text-muted-foreground">
              {t("DeliveryTime.when")}: {when}
            </span>
          )}
        </div>
        <span className={cn("text-sm font-semibold", failed ? "text-destructive" : status === "delivered" ? "text-success" : "text-ink")}>
          {statusText}
        </span>
      </div>

      {!failed && <OrderProgressBars status={status} isPickup={order.is_pickup === true} />}

      <div className="flex flex-wrap items-center gap-2">
        <Link href={`/${locale}/orders/${order.id.slice(0, 8)}`} className={outlineBtn}>
          {t("OrderTracking.trackOrder")}
        </Link>
        {lines.length > 0 && (
          <button
            type="button"
            disabled={reordering}
            onClick={handleReorder}
            className={cn(outlineBtn, added && "border-success bg-success text-white hover:bg-success")}
          >
            {added ? <Check size={14} aria-hidden="true" /> : <RotateCcw size={14} aria-hidden="true" />}
            {added ? t("StoreBuy.account.addedToCart") : t("Profile.reorderAll")}
          </button>
        )}
        <button
          type="button"
          onClick={() => setExpanded((v) => !v)}
          aria-expanded={expanded}
          aria-controls={detailsId}
          className="ml-auto inline-flex h-11 items-center gap-1 rounded-[10px] px-2 text-sm font-medium text-muted-foreground transition-colors hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:h-10"
        >
          {t("StoreBuy.account.details")}
          <ChevronDown size={16} aria-hidden="true" className={cn("transition-transform duration-[220ms] ease-d motion-reduce:transition-none", expanded && "rotate-180")} />
        </button>
      </div>

      <div
        id={detailsId}
        className={cn(
          "grid transition-[grid-template-rows,visibility] duration-[220ms] ease-d motion-reduce:transition-none",
          expanded ? "visible grid-rows-[1fr]" : "invisible grid-rows-[0fr]",
        )}
      >
        <div className="min-h-0 overflow-hidden">
          <div className="flex flex-col gap-2 rounded-xl bg-muted p-4 text-sm">
            {lines.map((item: any) => (
              <div key={item.id} className="flex justify-between gap-3">
                <span className="line-clamp-1 flex-1 text-text-2">{item.product_title_snapshot} ×{item.quantity}</span>
                <span className="tabular shrink-0 font-medium text-ink">{formatAzn(item.line_total)}</span>
              </div>
            ))}
            {Number(order.discount_azn) > 0 && (
              <p className="tabular font-medium text-success">{t("Profile.orderDiscount")} -{formatAzn(order.discount_azn)}</p>
            )}
            <p className="border-t border-border pt-2 text-muted-foreground">
              {formatDisplayDate(order.created_at, locale, { year: true, time: true })} · {order.delivery_address}
            </p>
            {order.notes && <p className="text-muted-foreground italic">{t("Profile.note")} {order.notes}</p>}
          </div>
        </div>
      </div>
    </article>
  );
}
