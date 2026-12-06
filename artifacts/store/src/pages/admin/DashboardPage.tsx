import { useEffect, useRef, useState } from "react";
import { Link } from "wouter";
import { AlertTriangle } from "lucide-react";
import { getProxyUrl } from "@/lib/image-proxy";
import { ORDER_STATUS_KEYS } from "@/lib/order-status-keys";
import { useI18n } from "@/lib/i18n/context";
import {
  LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip,
  ResponsiveContainer, PieChart, Pie, Cell, Legend,
  BarChart, Bar,
} from "recharts";
import { getDateRange, type DatePreset, type DateRange } from "@/lib/dashboard-date-range";
import { KpiCard, computeDelta } from "@/components/admin/dashboard/KpiCard";
import { Skeleton, RevenueTooltip } from "@/components/admin/dashboard/DashboardWidgets";
import {
  EMPTY_KPIS,
  buildStatusBuckets,
  fillDailyRevenueBuckets,
  type DailyRevenue,
  type DashboardKpis,
  type DashboardSummaryResponse,
  type RecentOrder,
  type RevenueByCat,
  type SignalsSummary,
  type StatusBucket,
  type TopProduct,
} from "@/components/admin/dashboard/dashboard-summary";

interface LowStockSignalVariant {
  variant_id: string;
  product_id: string;
  product_title: string | null;
  variant_sku: string | null;
  available_quantity: number;
  threshold: number;
  status: "out" | "low";
}
import { adminFetch, adminJson } from "@/lib/admin-fetch";
import { apiUrl } from "@/lib/api";
import { toastAdminError } from "@/hooks/use-toast";

const STATUS_COLORS: Record<string, string> = {
  pending: "bg-yellow-500/20 text-yellow-400",
  phone_verified: "bg-blue-500/20 text-blue-400",
  courier_assigned: "bg-purple-500/20 text-purple-400",
  shipped: "bg-indigo-500/20 text-indigo-400",
  delivered: "bg-green-500/20 text-green-400",
  refused_at_delivery: "bg-red-500/20 text-red-400",
  cancelled: "bg-gray-500/20 text-gray-400",
};

// ─── Main Page ────────────────────────────────────────────────
export default function DashboardPage() {
  const { t, locale } = useI18n();
  const statusLabel = (s: string) => (ORDER_STATUS_KEYS[s] ? t(ORDER_STATUS_KEYS[s]) : s.replace(/_/g, " "));
  const tRef = useRef(t);
  tRef.current = t;
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [reloadNonce, setReloadNonce] = useState(0);
  const [preset, setPreset] = useState<DatePreset>("thisMonth");
  const [dateRange, setDateRange] = useState<DateRange>(() => getDateRange("thisMonth"));

  // KPIs
  const [kpis, setKpis] = useState<DashboardKpis>(EMPTY_KPIS);

  // Charts & lists
  const [dailyRevenue, setDailyRevenue] = useState<DailyRevenue[]>([]);
  const [statusBreakdown, setStatusBreakdown] = useState<StatusBucket[]>([]);
  const [topProducts, setTopProducts] = useState<TopProduct[]>([]);
  const [recentOrders, setRecentOrders] = useState<RecentOrder[]>([]);
  const [lowStockSignals, setLowStockSignals] = useState<LowStockSignalVariant[]>([]);
  const [revenueByCategory, setRevenueByCategory] = useState<RevenueByCat[]>([]);
  const [signals, setSignals] = useState<SignalsSummary | null>(null);
  const requestIdRef = useRef(0);

  useEffect(() => {
    const requestId = ++requestIdRef.current;
    const controller = new AbortController();
    const isStale = () => controller.signal.aborted || requestId !== requestIdRef.current;
    const { from, to, compareFrom, compareTo } = dateRange;
    let tz = "Asia/Baku";
    try {
      tz = Intl.DateTimeFormat().resolvedOptions().timeZone || "Asia/Baku";
    } catch {
      tz = "Asia/Baku";
    }
    const params = new URLSearchParams({
      from: from.toISOString(),
      to: to.toISOString(),
      compareFrom: compareFrom.toISOString(),
      compareTo: compareTo.toISOString(),
      tz,
    });

    setLoading(true);
    setLoadError(null);

    const loadSummary = async () => {
      try {
        const data = await adminJson<DashboardSummaryResponse>(
          `${apiUrl("/admin/dashboard/summary")}?${params.toString()}`,
          { signal: controller.signal },
        );
        if (isStale()) return;

        setKpis(data.kpis);
        setDailyRevenue(fillDailyRevenueBuckets(from, to, data.dailyRevenue ?? []));
        setStatusBreakdown(buildStatusBuckets(data.statusBreakdown ?? []));
        setTopProducts(data.topProducts ?? []);
        setRevenueByCategory(data.revenueByCategory ?? []);
        setRecentOrders(data.recentOrders ?? []);
        setLoading(false);
      } catch (err: unknown) {
        if (isStale()) return;
        const message =
          err instanceof Error && !(err instanceof SyntaxError) && err.message
            ? err.message
            : tRef.current("Admin.Common.error");
        setLoadError(message);
        toastAdminError(tRef.current, err);
        setLoading(false);
      }
    };

    const loadSignals = async () => {
      try {
        const [sigRes, lowRes] = await Promise.all([
          adminFetch(apiUrl("/admin/inventory/signals/summary"), { signal: controller.signal }),
          adminFetch(apiUrl("/admin/inventory/signals/low-stock"), { signal: controller.signal }),
        ]);
        if (isStale()) return;
        if (sigRes?.ok) {
          const sigData: SignalsSummary = await sigRes.json();
          if (!isStale()) {
            setSignals(sigData);
          }
        }
        if (lowRes?.ok) {
          const lowData = await lowRes.json();
          if (!isStale() && Array.isArray(lowData?.variants)) {
            setLowStockSignals(lowData.variants);
          }
        }
      } catch {
        // Signals are non-blocking for core dashboard
      }
    };

    void loadSummary();
    void loadSignals();

    return () => controller.abort();
  }, [dateRange, reloadNonce]);

  const changePreset = (p: DatePreset) => { setPreset(p); setDateRange(getDateRange(p)); };
  const tickInterval = Math.max(1, Math.floor((dailyRevenue.length - 1) / 5));

  return (
    <div className="space-y-8">
      {/* ── Header with date range selector ── */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <h1 className="text-2xl font-bold">{t("Admin.Dashboard.title")}</h1>
        <div className="flex items-center gap-1.5 flex-wrap">
          {(["7d", "30d", "thisMonth", "90d"] as DatePreset[]).map((p) => (
            <button
              key={p}
              type="button"
              onClick={() => changePreset(p)}
              className={`px-3 py-2.5 min-h-11 sm:min-h-0 sm:py-1.5 rounded-lg text-xs font-medium transition ${
                preset === p ? "bg-primary text-primary-foreground" : "bg-muted/50 text-muted-foreground hover:bg-muted"
              }`}
            >
              {p === "7d" ? t("Admin.Dashboard.preset7d") : p === "30d" ? t("Admin.Dashboard.preset30d") : p === "thisMonth" ? t("Admin.Dashboard.presetThisMonth") : t("Admin.Dashboard.preset90d")}
            </button>
          ))}
          <span className="text-xs text-muted-foreground ml-1 hidden sm:inline">
            {t(dateRange.labelKey)}
          </span>
        </div>
      </div>

      {loadError && (
        <div
          role="alert"
          className="bg-destructive/10 border border-destructive/30 text-destructive rounded-xl px-5 py-4 flex items-center justify-between gap-4 flex-wrap"
        >
          <div className="space-y-0.5">
            <p className="text-sm font-semibold">{t("Admin.Common.error")}</p>
            <p className="text-xs opacity-90">{loadError}</p>
          </div>
          <button
            type="button"
            onClick={() => setReloadNonce((n) => n + 1)}
            className="px-3 py-1.5 rounded-lg border border-destructive/40 bg-background text-foreground text-xs font-medium hover:bg-muted transition"
          >
            {t("Admin.Common.retry")}
          </button>
        </div>
      )}

      {/* ── Row 1 KPIs ── */}
      {loading ? (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          {[...Array(4)].map((_, i) => (
            <div key={i} className="bg-card border border-border rounded-xl p-5 space-y-3">
              <Skeleton className="h-3 w-24" /><Skeleton className="h-7 w-32" /><Skeleton className="h-3 w-20" />
            </div>
          ))}
        </div>
      ) : (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          <KpiCard label={t("Admin.Dashboard.revenue")} value={`${kpis.revenueCurrent.toFixed(2)} AZN`} accent="text-primary" pct={computeDelta(kpis.revenueCurrent, kpis.revenuePrev)} />
          <KpiCard label={t("Admin.Dashboard.orders")} value={kpis.ordersCurrent} sub={`${kpis.pendingCurrent} ${t("Admin.Dashboard.pending")}`} accent="text-blue-400" pct={computeDelta(kpis.ordersCurrent, kpis.ordersPrev)} />
          <KpiCard label={t("Admin.Dashboard.avgOrderValue")} value={`${kpis.aovCurrent.toFixed(2)} AZN`} accent="text-purple-400" pct={computeDelta(kpis.aovCurrent, kpis.aovPrev)} />
          <KpiCard label={t("Admin.Dashboard.pendingOrders")} value={kpis.pendingCurrent} sub={t("Admin.Dashboard.awaitingAction")} accent="text-yellow-400" pct={computeDelta(kpis.pendingCurrent, kpis.pendingPrev)} />
        </div>
      )}

      {/* ── Row 2 KPIs ── */}
      {!loading && (
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <KpiCard label={t("Admin.Dashboard.newCustomers")} value={kpis.customersCurrent} accent="text-cyan-400" pct={computeDelta(kpis.customersCurrent, kpis.customersPrev)} />
          <KpiCard
            label={t("Admin.Dashboard.cancellationRate")}
            value={`${kpis.cancelRateCurrent.toFixed(1)}%`}
            sub={`${kpis.cancelledCurrent} ${t("Admin.Dashboard.cancelled")}`}
            accent={kpis.cancelRateCurrent > 10 ? "text-red-400" : "text-green-400"}
            pct={computeDelta(kpis.cancelRateCurrent, kpis.cancelRatePrev)}
            invertDelta
          />
          <KpiCard label={t("Admin.Dashboard.couponsUsed")} value={kpis.couponUsageCurrent} sub={t("Admin.Dashboard.inSelectedPeriod")} accent="text-pink-400" pct={null} />
        </div>
      )}

      {/* ── Stock Signals Summary ── */}
      <div className="space-y-3">
        <h2 className="text-sm font-semibold text-muted-foreground uppercase tracking-wide">
          {t("Admin.Dashboard.stockSignals")}
        </h2>
        {loading ? (
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            {[...Array(3)].map((_, i) => (
              <div key={i} className="bg-card border border-border rounded-xl p-5 space-y-3">
                <Skeleton className="h-3 w-28" />
                <Skeleton className="h-7 w-16" />
                <Skeleton className="h-3 w-32" />
              </div>
            ))}
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <Link href="/admin/inventory?filter=low_stock" className="block focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary rounded-xl">
              <div className="bg-card border border-border hover:border-amber-500/50 transition rounded-xl p-5 flex flex-col gap-1.5 cursor-pointer">
                <p className="text-xs text-muted-foreground uppercase tracking-wide">{t("Admin.Dashboard.signalLowStock")}</p>
                <p className="text-2xl font-bold text-amber-500">{signals ? signals.low_stock_count : lowStockSignals.length}</p>
                <p className="text-xs text-muted-foreground">
                  {signals ? `${signals.out_of_stock_count} ${t("Admin.Dashboard.outOfStock")}` : t("Admin.Dashboard.signalLowStockSub")}
                </p>
              </div>
            </Link>
            <Link href="/admin/inventory?filter=not_selling" className="block focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary rounded-xl">
              <div className="bg-card border border-border hover:border-red-500/50 transition rounded-xl p-5 flex flex-col gap-1.5 cursor-pointer">
                <p className="text-xs text-muted-foreground uppercase tracking-wide">{t("Admin.Dashboard.signalNotSelling")}</p>
                <p className="text-2xl font-bold text-red-400">{signals?.dead_stock_count ?? 0}</p>
                <p className="text-xs text-muted-foreground">{t("Admin.Dashboard.signalNotSellingSub")}</p>
              </div>
            </Link>
            <Link href="/admin/inventory/reorder" className="block focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary rounded-xl">
              <div className="bg-card border border-border hover:border-primary/50 transition rounded-xl p-5 flex flex-col gap-1.5 cursor-pointer">
                <p className="text-xs text-muted-foreground uppercase tracking-wide">{t("Admin.Dashboard.signalReorder")}</p>
                <p className="text-2xl font-bold text-primary">
                  {signals?.reorder_suggestions_count !== null && signals?.reorder_suggestions_count !== undefined
                    ? signals.reorder_suggestions_count
                    : "—"}
                </p>
                <p className="text-xs text-muted-foreground">
                  {signals?.reorder_suggestions_count === null ? t("Admin.Dashboard.ownerOnly") : t("Admin.Dashboard.signalReorderSub")}
                </p>
              </div>
            </Link>
          </div>
        )}
      </div>

      {/* ── Low Stock Alert (SHL-010: single source of truth via /signals/low-stock) ── */}
      {!loading && lowStockSignals.length > 0 && (
        <div className="bg-card border border-amber-500/30 rounded-xl overflow-hidden">
          <div className="px-5 py-3 bg-amber-500/10 border-b border-amber-500/20 flex items-center gap-2">
            <AlertTriangle size={14} className="text-amber-500 shrink-0" />
            <h2 className="font-semibold text-sm text-amber-600">
              {t("Admin.Dashboard.lowStockAlert")} — {t("Admin.Dashboard.lowStockMessage").replace("{count}", String(signals?.low_stock_count ?? lowStockSignals.length))}
            </h2>
            <Link href="/admin/inventory?filter=low_stock" className="ml-auto text-xs text-amber-600 hover:underline shrink-0">
              {t("Admin.Dashboard.manage")}
            </Link>
          </div>
          <div className="divide-y divide-border">
            {lowStockSignals.slice(0, 10).map((item) => (
              <div key={item.variant_id} className="flex items-center gap-3 px-5 py-2.5 hover:bg-muted/20 transition">
                <span className="flex-1 text-sm truncate">
                  {item.product_title ?? item.product_id}
                  {item.variant_sku ? ` · ${item.variant_sku}` : ""}
                </span>
                <Link href={`/admin/products/${item.product_id}/edit`} className="text-xs text-primary hover:underline shrink-0">{t("Admin.Common.edit")}</Link>
                <span className={`text-sm font-bold shrink-0 w-20 text-right ${
                  item.status === "out" || item.available_quantity <= 0 ? "text-red-500" : "text-amber-500"
                }`}>
                  {item.available_quantity <= 0
                    ? t("Admin.Dashboard.outOfStock")
                    : t("Admin.Dashboard.stockLeft").replace("{count}", String(item.available_quantity))}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* ── Revenue Chart + Donut ── */}
      <div className="grid grid-cols-1 lg:grid-cols-[1fr_340px] gap-6">
        <div className="bg-card border border-border rounded-xl p-5">
          <h2 className="font-semibold mb-4">{t("Admin.Dashboard.revenueChart")} — {t(dateRange.labelKey)}</h2>
          {loading ? <Skeleton className="h-52 w-full" /> : (
            <ResponsiveContainer width="100%" height={210}>
              <LineChart data={dailyRevenue} margin={{ top: 4, right: 8, bottom: 0, left: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" />
                <XAxis dataKey="date" tick={{ fontSize: 10, fill: "hsl(var(--muted-foreground))" }} interval={tickInterval} tickLine={false} axisLine={false} />
                <YAxis tick={{ fontSize: 10, fill: "hsl(var(--muted-foreground))" }} tickLine={false} axisLine={false} tickFormatter={(v) => `${v} ₼`} width={52} />
                <Tooltip content={<RevenueTooltip />} />
                <Line type="monotone" dataKey="revenue" stroke="hsl(47 100% 50%)" strokeWidth={2} dot={false} activeDot={{ r: 4, fill: "hsl(47 100% 50%)" }} />
              </LineChart>
            </ResponsiveContainer>
          )}
        </div>

        <div className="bg-card border border-border rounded-xl p-5">
          <h2 className="font-semibold mb-4">{t("Admin.Dashboard.ordersByStatus")}</h2>
          {loading ? <Skeleton className="h-52 w-full" /> : statusBreakdown.length === 0 ? (
            <div className="h-52 flex items-center justify-center text-muted-foreground text-sm">{t("Admin.Dashboard.noOrdersYet")}</div>
          ) : (
            <ResponsiveContainer width="100%" height={210}>
              <PieChart>
                <Pie data={statusBreakdown} cx="50%" cy="45%" innerRadius={55} outerRadius={80} paddingAngle={2} dataKey="value">
                  {statusBreakdown.map((entry, i) => <Cell key={i} fill={entry.color} />)}
                </Pie>
                <Tooltip formatter={(value: any, name: any) => [value, statusLabel(String(name))]} contentStyle={{ background: "hsl(var(--popover))", border: "1px solid hsl(var(--border))", borderRadius: "8px", fontSize: "12px" }} />
                <Legend formatter={(value) => <span className="text-xs text-muted-foreground capitalize">{statusLabel(String(value))}</span>} />
              </PieChart>
            </ResponsiveContainer>
          )}
        </div>
      </div>

      {/* ── Revenue by Category ── */}
      {!loading && revenueByCategory.length > 0 && (
        <div className="bg-card border border-border rounded-xl p-5">
          <h2 className="font-semibold mb-4">{t("Admin.Dashboard.revenueByCategory")} — {t(dateRange.labelKey)}</h2>
          <ResponsiveContainer width="100%" height={Math.max(160, revenueByCategory.length * 38)}>
            <BarChart
              data={revenueByCategory}
              layout="vertical"
              margin={{ top: 0, right: 64, bottom: 0, left: 0 }}
            >
              <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" horizontal={false} />
              <XAxis
                type="number"
                tick={{ fontSize: 10, fill: "hsl(var(--muted-foreground))" }}
                tickFormatter={(v) => `${v} ₼`}
                tickLine={false}
                axisLine={false}
              />
              <YAxis
                type="category"
                dataKey="title"
                tick={{ fontSize: 11, fill: "hsl(var(--foreground))" }}
                tickLine={false}
                axisLine={false}
                width={130}
              />
              <Tooltip
                formatter={(v: any) => [`${Number(v).toFixed(2)} AZN`, t("Admin.Dashboard.revenue")]}
                contentStyle={{
                  background: "hsl(var(--popover))",
                  border: "1px solid hsl(var(--border))",
                  borderRadius: "8px",
                  fontSize: "12px",
                }}
              />
              <Bar
                dataKey="revenue"
                fill="hsl(47 100% 50%)"
                radius={[0, 4, 4, 0]}
                label={{
                  position: "right",
                  formatter: (v: number) => `${Number(v).toFixed(0)} ₼`,
                  fontSize: 10,
                  fill: "hsl(var(--muted-foreground))",
                }}
              />
            </BarChart>
          </ResponsiveContainer>
        </div>
      )}

      {/* ── Top Products ── */}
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

      {/* ── Recent Orders ── */}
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
                  <td className="px-6 py-3 text-right text-muted-foreground text-xs">{new Date(order.created_at).toLocaleDateString(locale)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
