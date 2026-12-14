import { useEffect, useId, useRef, useState } from "react";
import { Link } from "wouter";
import { ChevronDown, Check, RotateCcw } from "lucide-react";
import { useCart } from "@/lib/cart/context";
import { useI18n } from "@/lib/i18n/context";
import { cn } from "@/lib/utils";
import { OrderProgressBars } from "./OrderProgressBars";

/** Status label keys, shared with the tracking page. */
const STATUS_LABEL_KEYS: Record<string, string> = {
  pending: "OrderTracking.stepPending",
  phone_verified: "OrderTracking.stepVerified",
  courier_assigned: "OrderTracking.stepCourierAssigned",
  shipped: "OrderTracking.stepShipped",
  delivered: "OrderTracking.stepDelivered",
  refused_at_delivery: "OrderTracking.statusRefusedAtDelivery",
  cancelled: "OrderTracking.statusCancelled",
};

const LOCALE_MAP: Record<string, string> = { az: "az-AZ", ru: "ru-RU", en: "en-US" };

/**
 * One order in the account (Account + MShopAccount boards): number and date, item count and total, the
 * status in words, four progress bars, then "Track" and "Order again". "Details" folds open the lines,
 * address and note.
 */
export function OrderCard({ order, locale, index = 0 }: { order: any; locale: string; index?: number }) {
  const [expanded, setExpanded] = useState(false);
  const [added, setAdded] = useState(false);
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
  const created = new Date(order.created_at).toLocaleDateString(LOCALE_MAP[locale] ?? "en-US", { day: "numeric", month: "long" });

  const handleReorder = (e: React.MouseEvent) => {
    e.stopPropagation();
    for (const item of order.order_items ?? []) {
      const price = Number(item.product_price_snapshot);
      if (!Number.isFinite(price) || price <= 0) continue;
      addItem({
        product_id: item.product_id ?? item.id,
        slug: item.product_id ?? "",
        title: item.product_title_snapshot,
        price,
        image: null,
      }, item.quantity);
    }
    setAdded(true);
    if (addedTimer.current !== null) window.clearTimeout(addedTimer.current);
    addedTimer.current = window.setTimeout(() => setAdded(false), 2000);
  };

  const outlineBtn =
    "d-press inline-flex h-11 items-center justify-center gap-1.5 whitespace-nowrap rounded-[10px] border border-input bg-background px-3.5 " +
    "text-sm font-medium text-ink hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:h-10";

  return (
    <article
      className="d-rise flex flex-col gap-3.5 rounded-2xl bg-background p-4 sm:rounded-none sm:border-b sm:border-border sm:px-0 sm:py-5"
      style={{ "--i": index } as React.CSSProperties}
    >
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <div className="flex min-w-0 flex-col gap-0.5">
          <h3 className="text-[15px] font-semibold text-ink sm:text-base">
            <span className="font-mono">#{order.id.slice(0, 8).toUpperCase()}</span> · {created}
          </h3>
          <span className="tabular text-sm text-muted-foreground">
            {t("StoreBuy.account.itemsCount").replace("{count}", String(itemCount))} · {Number(order.total_azn).toFixed(2)} AZN
          </span>
        </div>
        <span className={cn("text-sm font-semibold", failed ? "text-destructive" : status === "delivered" ? "text-success" : "text-ink")}>
          {statusText}
        </span>
      </div>

      {!failed && <OrderProgressBars status={status} />}

      <div className="flex flex-wrap items-center gap-2">
        <Link href={`/${locale}/orders/${order.id.slice(0, 8)}`} className={outlineBtn}>
          {t("OrderTracking.trackOrder")}
        </Link>
        {lines.length > 0 && (
          <button
            type="button"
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
                <span className="tabular shrink-0 font-medium text-ink">{Number(item.line_total).toFixed(2)} AZN</span>
              </div>
            ))}
            {Number(order.discount_azn) > 0 && (
              <p className="tabular font-medium text-success">{t("Profile.orderDiscount")} -{Number(order.discount_azn).toFixed(2)} AZN</p>
            )}
            <p className="border-t border-border pt-2 text-muted-foreground">
              {new Date(order.created_at).toLocaleString()} · {order.delivery_address}
            </p>
            {order.notes && <p className="text-muted-foreground italic">{t("Profile.note")} {order.notes}</p>}
          </div>
        </div>
      </div>
    </article>
  );
}
