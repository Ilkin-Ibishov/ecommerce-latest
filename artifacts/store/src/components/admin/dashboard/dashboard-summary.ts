export interface DailyRevenue {
  date: string;
  revenue: number;
}

export interface StatusBucket {
  name: string;
  value: number;
  color: string;
}

export interface TopProduct {
  product_id: string;
  title: string;
  units: number;
  revenue: number;
  image: string | null;
}

export interface LowStockProduct {
  id: string;
  stock: number;
  title: string;
  image: string | null;
}

export interface RevenueByCat {
  category_id?: string;
  title: string;
  revenue: number;
}

export interface SignalsSummary {
  low_stock_count: number;
  out_of_stock_count: number;
  dead_stock_count: number;
  reorder_suggestions_count: number | null;
}

export interface RecentOrder {
  id: string;
  /** #715: the store's running order number, shown as "#1001". */
  order_number?: number | null;
  status: string;
  total_azn: number | string;
  customer_name: string | null;
  customer_phone: string | null;
  created_at: string;
}

export interface DashboardKpis {
  revenueCurrent: number;
  revenuePrev: number;
  ordersCurrent: number;
  ordersPrev: number;
  revenueOrdersCurrent: number;
  revenueOrdersPrev: number;
  aovCurrent: number;
  aovPrev: number;
  pendingCurrent: number;
  pendingPrev: number;
  cancelledCurrent: number;
  cancelledPrev: number;
  customersCurrent: number;
  customersPrev: number;
  cancelRateCurrent: number;
  cancelRatePrev: number;
  couponUsageCurrent: number;
}

export interface DashboardSummaryResponse {
  kpis: DashboardKpis;
  dailyRevenue: DailyRevenue[];
  statusBreakdown: Array<{ status: string; count: number }>;
  topProducts: TopProduct[];
  revenueByCategory: RevenueByCat[];
  recentOrders: RecentOrder[];
  lowStockProducts: LowStockProduct[];
}

export const EMPTY_KPIS: DashboardKpis = {
  revenueCurrent: 0,
  revenuePrev: 0,
  ordersCurrent: 0,
  ordersPrev: 0,
  revenueOrdersCurrent: 0,
  revenueOrdersPrev: 0,
  aovCurrent: 0,
  aovPrev: 0,
  pendingCurrent: 0,
  pendingPrev: 0,
  cancelledCurrent: 0,
  cancelledPrev: 0,
  customersCurrent: 0,
  customersPrev: 0,
  cancelRateCurrent: 0,
  cancelRatePrev: 0,
  couponUsageCurrent: 0,
};

export const PIE_COLORS: Record<string, string> = {
  pending: "#eab308",
  phone_verified: "#3b82f6",
  preparing: "#0ea5e9",
  ready_for_dispatch: "#8b5cf6",
  shipped: "#6366f1",
  delivery_failed: "#f97316",
  delivered: "#22c55e",
  refused_at_delivery: "#ef4444",
  cancelled: "#6b7280",
};

/**
 * Fill daily revenue chart buckets (DD/MM labels) across local calendar dates
 * [from, to] (matching `getDateRange()`), merging sparse YYYY-MM-DD SQL buckets
 * so zero-sales days still render on the X-axis.
 */
export function fillDailyRevenueBuckets(
  from: Date,
  to: Date,
  buckets: DailyRevenue[],
): DailyRevenue[] {
  const byIsoDay = new Map<string, number>();
  for (const b of buckets) {
    byIsoDay.set(b.date, Number(b.revenue) || 0);
  }

  const startYear = from.getFullYear();
  const startMonth = from.getMonth();
  const startDay = from.getDate();
  const startMidnight = new Date(startYear, startMonth, startDay);
  const endMidnight = new Date(to.getFullYear(), to.getMonth(), to.getDate());
  const totalDays = Math.max(
    1,
    Math.round((endMidnight.getTime() - startMidnight.getTime()) / 86400000) + 1,
  );

  const filled: DailyRevenue[] = [];
  for (let i = 0; i < totalDays; i++) {
    const d = new Date(startYear, startMonth, startDay + i);
    const yyyy = d.getFullYear();
    const mm = String(d.getMonth() + 1).padStart(2, "0");
    const dd = String(d.getDate()).padStart(2, "0");
    const isoDay = `${yyyy}-${mm}-${dd}`;
    filled.push({
      date: `${dd}/${mm}`,
      revenue: byIsoDay.get(isoDay) ?? 0,
    });
  }
  return filled;
}

export function buildStatusBuckets(
  rows: Array<{ status: string; count: number }>,
): StatusBucket[] {
  return rows
    .map((r) => ({
      name: r.status,
      value: Number(r.count) || 0,
      color: PIE_COLORS[r.status] ?? "#9ca3af",
    }))
    .sort((a, b) => b.value - a.value);
}
