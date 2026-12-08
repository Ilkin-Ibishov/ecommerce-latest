import { Link } from "wouter";
import { getProxyUrl } from "@/lib/image-proxy";
import { ORDER_STATUS_KEYS } from "@/lib/order-status-keys";
import { useI18n } from "@/lib/i18n/context";
import type { DateRange } from "@/lib/dashboard-date-range";
import { Skeleton } from "@/components/admin/dashboard/DashboardWidgets";
import type { RecentOrder, TopProduct } from "@/components/admin/dashboard/dashboard-summary";
import { formatDate } from "@/lib/format-date";

const STATUS_COLORS: Record<string, string> = {
  pending: "bg-yellow-500/20 text-yellow-400",
  phone_verified: "bg-blue-500/20 text-blue-400",
  courier_assigned: "bg-purple-500/20 text-purple-400",
  shipped: "bg-indigo-500/20 text-indigo-400",
  delivered: "bg-green-500/20 text-green-400",
  refused_at_delivery: "bg-red-500/20 text-red-400",
  cancelled: "bg-gray-500/20 text-gray-400",
};

export function TopProductsTable({ loading, dateRange, topProducts }: { loading: boolean; dateRange: DateRange; topProducts: TopProduct[] }) {
  const { t } = useI18n();
  return (
    <div className="bg-card border border-border rounded-xl overflow-hidden">
      <div className="px-6 py-4 border-b border-border">
        <h2 className="font-semibold">{t("Admin.Dashboard.topProducts")} — {t(dateRange.labelKey)}</h2>
        <p className="text-xs text-muted-foreground mt-0.5">{t("Admin.Dashboard.topProductsSub")}</p>
      </div>
      {loading ? (
        <div className="p-6 space-y-3">
          {[...Array(5)].map((_, i) => (
            <div key={i} className="flex items-center gap-3">
              <Skeleton className="h-10 w-10 rounded-lg shrink-0" /><Skeleton className="h-4 flex-1" /><Skeleton className="h-4 w-16" /><Skeleton className="h-4 w-20" />
            </div>
          ))}
        </div>
      ) : topProducts.length === 0 ? (
        <div className="px-6 py-8 text-center text-muted-foreground text-sm">{t("Admin.Dashboard.noSalesData")}</div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-border text-muted-foreground">
                <th className="text-left px-6 py-3 font-medium">{t("Admin.Dashboard.columnRank")}</th>
                <th className="text-left px-6 py-3 font-medium">{t("Admin.Dashboard.columnProduct")}</th>
                <th className="text-right px-6 py-3 font-medium">{t("Admin.Dashboard.columnUnitsSold")}</th>
                <th className="text-right px-6 py-3 font-medium">{t("Admin.Dashboard.columnRevenue")}</th>
              </tr>
            </thead>
            <tbody>
              {topProducts.map((p, idx) => {
                const isReal = !p.product_id.startsWith("snapshot:");
                return (
                  <tr key={p.product_id} className="border-b border-border/50 hover:bg-muted/30 transition">
                    <td className="px-6 py-3 text-muted-foreground font-mono text-xs">{idx + 1}</td>
                    <td className="px-6 py-3">
                      <div className="flex items-center gap-3">
                        <div className="w-10 h-10 rounded-lg bg-muted shrink-0 overflow-hidden">
                          {p.image ? <img src={getProxyUrl(p.image, "thumbnail")} alt={p.title} className="w-full h-full object-cover" onError={(e) => { (e.currentTarget as HTMLImageElement).src = p.image!; }} /> : <div className="w-full h-full flex items-center justify-center text-muted-foreground/40 text-xs">?</div>}
                        </div>
                        {isReal ? (
                          <Link href={`/admin/products/${p.product_id}/edit`} className="font-medium hover:text-primary transition line-clamp-1">{p.title}</Link>
                        ) : (
                          <span className="font-medium line-clamp-1 text-muted-foreground">{p.title}</span>
                        )}
                      </div>
                    </td>
                    <td className="px-6 py-3 text-right text-muted-foreground">{p.units}</td>
                    <td className="px-6 py-3 text-right font-semibold text-primary">{p.revenue.toFixed(2)} AZN</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

export function RecentOrdersTable({ loading, recentOrders }: { loading: boolean; recentOrders: RecentOrder[] }) {
  const { t, locale } = useI18n();
  const statusLabel = (s: string) => (ORDER_STATUS_KEYS[s] ? t(ORDER_STATUS_KEYS[s]) : s.replace(/_/g, " "));
  return (
    <div className="bg-card border border-border rounded-xl overflow-hidden">
      <div className="px-6 py-4 border-b border-border flex items-center justify-between">
        <h2 className="font-semibold">{t("Admin.Dashboard.recentOrders")}</h2>
        <Link href="/admin/orders" className="text-xs text-primary hover:underline">{t("Admin.Dashboard.viewAll")}</Link>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[560px] text-sm">
          <thead>
            <tr className="border-b border-border text-muted-foreground">
              <th className="text-left px-6 py-3 font-medium">{t("Admin.Dashboard.columnOrderId")}</th>
              <th className="text-left px-6 py-3 font-medium">{t("Admin.Dashboard.columnCustomer")}</th>
              <th className="text-left px-6 py-3 font-medium">{t("Admin.Dashboard.columnStatus")}</th>
              <th className="text-right px-6 py-3 font-medium">{t("Admin.Dashboard.columnTotal")}</th>
              <th className="text-right px-6 py-3 font-medium">{t("Admin.Dashboard.columnDate")}</th>
            </tr>
          </thead>
          <tbody>
            {loading ? (
              [...Array(5)].map((_, i) => (
                <tr key={i} className="border-b border-border/50">
                  <td className="px-6 py-3"><Skeleton className="h-4 w-20" /></td>
                  <td className="px-6 py-3"><Skeleton className="h-4 w-32" /></td>
                  <td className="px-6 py-3"><Skeleton className="h-5 w-20 rounded-full" /></td>
                  <td className="px-6 py-3 text-right"><Skeleton className="h-4 w-16 ml-auto" /></td>
                  <td className="px-6 py-3 text-right"><Skeleton className="h-4 w-16 ml-auto" /></td>
                </tr>
              ))
            ) : recentOrders.length === 0 ? (
              <tr><td colSpan={5} className="px-6 py-8 text-center text-muted-foreground">{t("Admin.Dashboard.noOrdersYet")}</td></tr>
            ) : recentOrders.map((order) => (
              <tr key={order.id} className="border-b border-border/50 hover:bg-muted/30 transition">
                <td className="px-6 py-3">
                  <Link href={`/admin/orders/${order.id}`} className="font-mono text-xs text-primary hover:underline">
                    #{String(order.id).slice(0, 8).toUpperCase()}
                  </Link>
                </td>
                <td className="px-6 py-3">
                  <div className="font-medium">{order.customer_name}</div>
                  <div className="text-xs text-muted-foreground">{order.customer_phone}</div>
                </td>
                <td className="px-6 py-3">
                  <span className={`px-2 py-1 rounded-full text-xs font-medium ${STATUS_COLORS[order.status] ?? "bg-muted text-muted-foreground"}`}>
                    {statusLabel(String(order.status))}
                  </span>
                </td>
                <td className="px-6 py-3 text-right font-medium">{Number(order.total_azn).toFixed(2)} AZN</td>
                <td className="px-6 py-3 text-right text-muted-foreground text-xs">{formatDate(order.created_at)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
