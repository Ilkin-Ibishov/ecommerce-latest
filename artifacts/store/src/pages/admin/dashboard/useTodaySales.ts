import { useQuery } from "@tanstack/react-query";
import { cashGet } from "@/components/admin/cash/cash-api";
import { bakuToday, lastDays, type MoneySummary } from "@/components/admin/money/money-api";
import { DASHBOARD_SWR_STALE_MS, DEFAULT_QUERY_GC_MS } from "@/lib/query-defaults";
import { getStoreId } from "@/lib/store-context";
import { useAdminRole } from "@/lib/hooks/useAdminRole";

export interface TodaySales {
  today: MoneySummary | null;
  yesterday: MoneySummary | null;
  loading: boolean;
  failed: boolean;
}

/** One business day's money summary (the owner-only endpoint MoneyPage uses), for from = to = day. */
function daySummary(day: string, signal: AbortSignal): Promise<MoneySummary> {
  return cashGet<MoneySummary>(`/admin/money/summary?from=${day}&to=${day}`, { signal });
}

/** Today's and yesterday's money summaries (Asia/Baku), for the Bu gün tiles. Served via SWR (staleTime: 0, gcTime: 5 min). */
export function useTodaySales(reloadNonce: number): TodaySales {
  const storeId = getStoreId();
  const { userId } = useAdminRole();
  const today = bakuToday();
  // lastDays(2) runs from yesterday to today, so its `from` is yesterday.
  const yesterday = lastDays(2).from;

  const query = useQuery({
    queryKey: ["admin", "dashboard", "today-sales", storeId, userId, today, yesterday, reloadNonce],
    queryFn: ({ signal }) => Promise.all([daySummary(today, signal), daySummary(yesterday, signal)]),
    staleTime: DASHBOARD_SWR_STALE_MS,
    gcTime: DEFAULT_QUERY_GC_MS,
    retry: false,
  });

  if (query.isError) {
    return { today: null, yesterday: null, loading: false, failed: true };
  }
  if (query.isPending) {
    return { today: null, yesterday: null, loading: true, failed: false };
  }
  return {
    today: query.data?.[0] ?? null,
    yesterday: query.data?.[1] ?? null,
    loading: false,
    failed: false,
  };
}
