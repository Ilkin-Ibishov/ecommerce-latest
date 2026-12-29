import { useEffect, useMemo, useRef } from "react";
import { useQuery } from "@tanstack/react-query";
import { adminFetch, adminJson } from "@/lib/admin-fetch";
import { apiUrl } from "@/lib/api";
import { fetchAgedOrderHoldsCount } from "@/lib/queries/order-aged-holds";
import { toastAdminError } from "@/hooks/use-toast";
import type { DateRange } from "@/lib/dashboard-date-range";
import {
  EMPTY_KPIS,
  buildStatusBuckets,
  fillDailyRevenueBuckets,
  type DashboardSummaryResponse,
  type SignalsSummary,
} from "@/components/admin/dashboard/dashboard-summary";
import type { LowStockSignalVariant } from "./types";
import { DASHBOARD_SWR_STALE_MS, DEFAULT_QUERY_GC_MS } from "@/lib/query-defaults";
import { getStoreId } from "@/lib/store-context";
import { useAdminRole } from "@/lib/hooks/useAdminRole";

interface SignalsPayload {
  signals: SignalsSummary | null;
  lowStockSignals: LowStockSignalVariant[];
  signalsFailed: boolean;
  lowStockFailed: boolean;
}

export function useDashboardData(
  t: (key: string) => string,
  dateRange: DateRange,
  reloadNonce: number,
) {
  const tRef = useRef(t);
  tRef.current = t;
  const lastToastedErrorRef = useRef<unknown>(null);
  const storeId = getStoreId();
  const { userId } = useAdminRole();

  const { from, to, compareFrom, compareTo } = dateRange;
  const paramsString = useMemo(() => {
    let tz = "Asia/Baku";
    try {
      tz = Intl.DateTimeFormat().resolvedOptions().timeZone || "Asia/Baku";
    } catch {
      tz = "Asia/Baku";
    }
    return new URLSearchParams({
      from: from.toISOString(),
      to: to.toISOString(),
      compareFrom: compareFrom.toISOString(),
      compareTo: compareTo.toISOString(),
      tz,
    }).toString();
  }, [from, to, compareFrom, compareTo]);

  const summaryQuery = useQuery({
    queryKey: ["admin", "dashboard", "summary", storeId, userId, paramsString, reloadNonce],
    queryFn: ({ signal }) =>
      adminJson<DashboardSummaryResponse>(
        `${apiUrl("/admin/dashboard/summary")}?${paramsString}`,
        { signal },
      ),
    staleTime: DASHBOARD_SWR_STALE_MS,
    gcTime: DEFAULT_QUERY_GC_MS,
    retry: false,
  });

  useEffect(() => {
    if (summaryQuery.error && lastToastedErrorRef.current !== summaryQuery.error) {
      lastToastedErrorRef.current = summaryQuery.error;
      toastAdminError(tRef.current, summaryQuery.error);
    }
  }, [summaryQuery.error]);

  const signalsQuery = useQuery<SignalsPayload>({
    queryKey: ["admin", "dashboard", "signals", storeId, userId, reloadNonce],
    queryFn: async ({ signal }) => {
      try {
        const [sigRes, lowRes] = await Promise.all([
          adminFetch(apiUrl("/admin/inventory/signals/summary"), { signal }),
          adminFetch(apiUrl("/admin/inventory/signals/low-stock"), { signal }),
        ]);
        const signalsFailed = !sigRes?.ok;
        const lowStockFailed = !lowRes?.ok;
        const signals = sigRes?.ok ? ((await sigRes.json()) as SignalsSummary) : null;
        let lowStockSignals: LowStockSignalVariant[] = [];
        if (lowRes?.ok) {
          const lowData = await lowRes.json();
          if (Array.isArray(lowData?.variants)) {
            lowStockSignals = lowData.variants;
          }
        }
        return { signals, lowStockSignals, signalsFailed, lowStockFailed };
      } catch {
        return { signals: null, lowStockSignals: [], signalsFailed: true, lowStockFailed: true };
      }
    },
    staleTime: DASHBOARD_SWR_STALE_MS,
    gcTime: DEFAULT_QUERY_GC_MS,
    retry: false,
  });

  const agedHoldsQuery = useQuery({
    queryKey: ["admin", "dashboard", "aged-holds", storeId, userId, reloadNonce],
    queryFn: ({ signal }) => fetchAgedOrderHoldsCount(signal),
    staleTime: DASHBOARD_SWR_STALE_MS,
    gcTime: DEFAULT_QUERY_GC_MS,
    retry: false,
  });

  const summary = summaryQuery.data;
  const kpis = summary?.kpis ?? EMPTY_KPIS;
  const dailyRevenue = useMemo(
    () => (summary ? fillDailyRevenueBuckets(from, to, summary.dailyRevenue ?? []) : []),
    [summary, from, to],
  );
  const statusBreakdown = useMemo(
    () => (summary ? buildStatusBuckets(summary.statusBreakdown ?? []) : []),
    [summary],
  );
  const topProducts = summary?.topProducts ?? [];
  const revenueByCategory = summary?.revenueByCategory ?? [];
  const recentOrders = summary?.recentOrders ?? [];

  const loadError = summaryQuery.error
    ? summaryQuery.error instanceof Error && !(summaryQuery.error instanceof SyntaxError) && summaryQuery.error.message
      ? summaryQuery.error.message
      : tRef.current("Admin.Common.error")
    : null;

  return {
    loading: summaryQuery.isPending,
    loadError,
    kpis,
    dailyRevenue,
    statusBreakdown,
    topProducts,
    recentOrders,
    lowStockSignals: signalsQuery.data?.lowStockSignals ?? [],
    revenueByCategory,
    signals: signalsQuery.data?.signals ?? null,
    agedOrderHoldsCount: agedHoldsQuery.data ?? 0,
    signalsFailed: signalsQuery.data?.signalsFailed ?? false,
    lowStockFailed: signalsQuery.data?.lowStockFailed ?? false,
    signalsLoading: signalsQuery.isPending,
  };
}
