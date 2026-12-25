import { Link } from "wouter";
import { ImageOff } from "lucide-react";
import { getProxyUrl } from "@/lib/image-proxy";
import { ORDER_STATUS_KEYS } from "@/lib/order-status-keys";
import { useI18n } from "@/lib/i18n/context";
import { cn } from "@/lib/utils";
import { useDelayedFlag } from "@/lib/hooks/useDelayedFlag";
import type { DateRange } from "@/lib/dashboard-date-range";
import { Skeleton } from "@/components/ui/skeleton";
import type { RecentOrder, TopProduct } from "@/components/admin/dashboard/dashboard-summary";
import { formatDate } from "@/lib/format-date";
import { orderLabel } from "@workspace/common";

const STATUS_DOT: Record<string, string> = {
  pending: "bg-warning",
  delivered: "bg-success",
  refused_at_delivery: "bg-destructive",
  cancelled: "bg-subtle",
};

function SkeletonRows({ show }: { show: boolean }) {
  if (!show) return null;
  return (
    <>
      {[0, 1, 2, 3].map((i) => (
        <li key={i} className="flex items-center gap-3 border-b border-border py-3">
          <Skeleton className="size-10 rounded-lg" /><Skeleton className="h-4 flex-1 rounded-md" /><Skeleton className="h-4 w-16 rounded-md" />
        </li>
      ))}
    </>
  );
}

export function TopProductsTable({ loading, dateRange, topProducts }: { loading: boolean; dateRange: DateRange; topProducts: TopProduct[] }) {
  const { t } = useI18n();
  const showSkeleton = useDelayedFlag(loading);
  return (
    <section aria-labelledby="today-top" className="flex min-w-0 flex-col">
      <div className="flex flex-col gap-0.5 pb-2.5">
        <h2 id="today-top" className="text-sm font-semibold text-ink">{t("Admin.Dashboard.topProducts")} · {t(dateRange.labelKey)}</h2>
        <p className="text-[13px] text-muted-foreground">{t("Admin.Dashboard.topProductsSub")}</p>
      </div>
      <ul className="border-t border-border">
        {loading ? <SkeletonRows show={showSkeleton} /> : topProducts.length === 0 ? (
          <li className="py-6 text-sm text-muted-foreground">{t("Admin.Dashboard.noSalesData")}</li>
        ) : topProducts.map((p, idx) => {
          const isReal = !p.product_id.startsWith("snapshot:");
          return (
            <li key={p.product_id} className="flex min-h-12 items-center gap-3 border-b border-border py-2.5 transition-colors duration-(--d-touch) hover:bg-muted">
              <span className="w-5 shrink-0 text-right text-xs text-subtle tabular-nums">{idx + 1}</span>
              <span className="flex size-10 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-muted">
                {p.image ? (
                  <img
                    src={getProxyUrl(p.image, "thumbnail")}
                    alt=""
                    loading="lazy"
                    className="size-full object-cover"
                    onError={(e) => { (e.currentTarget as HTMLImageElement).src = p.image!; }}
                  />
                ) : <ImageOff size={16} aria-hidden="true" className="text-subtle" />}
              </span>
              <span className="flex min-w-0 flex-1 flex-col">
                {isReal ? (
                  <Link href={`/admin/products/${p.product_id}/edit`} className="d-link self-start truncate text-sm font-medium text-ink">{p.title}</Link>
                ) : (
                  <span className="truncate text-sm font-medium text-muted-foreground">{p.title}</span>
                )}
                <span className="text-xs text-muted-foreground tabular-nums">{t("Admin.Dashboard.columnUnitsSold")}: {p.units}</span>
              </span>
              <span className="shrink-0 text-sm font-semibold text-ink tabular-nums">{p.revenue.toFixed(2)} AZN</span>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

export function RecentOrdersTable({ loading, recentOrders }: { loading: boolean; recentOrders: RecentOrder[] }) {
  const { t } = useI18n();
  const showSkeleton = useDelayedFlag(loading);
  const statusLabel = (s: string) => (ORDER_STATUS_KEYS[s] ? t(ORDER_STATUS_KEYS[s]) : s.replace(/_/g, " "));
  return (
    <section aria-labelledby="today-recent" className="flex min-w-0 flex-col">
      <div className="flex items-baseline justify-between gap-3 pb-2.5">
        <h2 id="today-recent" className="text-xl font-semibold tracking-[-0.02em] text-ink">{t("Admin.Dashboard.recentOrders")}</h2>
        <Link href="/admin/orders" className="d-link text-[13px] font-medium text-ink">{t("Admin.Dashboard.viewAll")}</Link>
      </div>
      <ul className="border-t border-border">
        {loading ? <SkeletonRows show={showSkeleton} /> : recentOrders.length === 0 ? (
          <li className="py-6 text-sm text-muted-foreground">{t("Admin.Dashboard.noOrdersYet")}</li>
        ) : recentOrders.map((order) => (
          <li key={order.id} className="border-b border-border">
            <Link
              href={`/admin/orders/${order.id}`}
              className="grid min-h-12 grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-0.5 px-1 py-2.5 transition-colors duration-(--d-touch) hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
            >
              <span className="truncate text-sm font-medium text-ink">
                <span className="font-mono text-xs text-muted-foreground">{orderLabel(order)}</span>
                {" · "}{order.customer_name ?? order.customer_phone ?? "—"}
              </span>
              <span className="text-sm font-semibold text-ink tabular-nums">{Number(order.total_azn).toFixed(2)} AZN</span>
              <span className="flex min-w-0 items-center gap-1.5 text-xs text-muted-foreground">
                <span aria-hidden="true" className={cn("size-1.5 shrink-0 rounded-full", STATUS_DOT[order.status] ?? "bg-foreground")} />
                <span className="truncate">
                  {statusLabel(String(order.status))}
                  {order.customer_name && order.customer_phone ? ` · ${order.customer_phone}` : ""}
                </span>
              </span>
              <span className="text-xs text-muted-foreground tabular-nums">{formatDate(order.created_at)}</span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
