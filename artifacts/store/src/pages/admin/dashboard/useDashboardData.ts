import { useEffect, useRef, useState } from "react";
import { adminFetch, adminJson } from "@/lib/admin-fetch";
import { apiUrl } from "@/lib/api";
import { fetchAgedOrderHoldsCount } from "@/lib/queries/order-aged-holds";
import { toastAdminError } from "@/hooks/use-toast";
import type { DateRange } from "@/lib/dashboard-date-range";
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
import type { LowStockSignalVariant } from "./types";

export function useDashboardData(
  t: (key: string) => string,
  dateRange: DateRange,
  reloadNonce: number,
) {
  const tRef = useRef(t);
  tRef.current = t;
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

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
  const [agedOrderHoldsCount, setAgedOrderHoldsCount] = useState(0);
  const [signalsFailed, setSignalsFailed] = useState(false);
  const [signalsLoading, setSignalsLoading] = useState(true);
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
      setSignalsLoading(true);
      try {
        const [sigRes, lowRes] = await Promise.all([
          adminFetch(apiUrl("/admin/inventory/signals/summary"), { signal: controller.signal }),
          adminFetch(apiUrl("/admin/inventory/signals/low-stock"), { signal: controller.signal }),
        ]);
        if (isStale()) return;
        setSignalsFailed(!sigRes?.ok);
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
        // Signals are non-blocking for core dashboard, but show an error state instead of zeros
        if (!isStale() && !controller.signal.aborted) setSignalsFailed(true);
      } finally {
        if (!isStale() && !controller.signal.aborted) setSignalsLoading(false);
      }
    };

    void loadSummary();
    void loadSignals();

    return () => controller.abort();
  }, [dateRange, reloadNonce]);

  useEffect(() => {
    const controller = new AbortController();
    void fetchAgedOrderHoldsCount(controller.signal).then((count) => {
      if (!controller.signal.aborted) setAgedOrderHoldsCount(count);
    });
    return () => controller.abort();
  }, [reloadNonce]);

  return {
    loading, loadError, kpis, dailyRevenue, statusBreakdown,
    topProducts, recentOrders, lowStockSignals, revenueByCategory, signals, agedOrderHoldsCount, signalsFailed, signalsLoading,
  };
}
