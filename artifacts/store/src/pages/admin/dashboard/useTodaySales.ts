import { useEffect, useState } from "react";
import { adminJson } from "@/lib/admin-fetch";
import { apiUrl } from "@/lib/api";
import { bakuToday, lastDays, type MoneySummary } from "@/components/admin/money/money-api";

export interface TodaySales {
  today: MoneySummary | null;
  yesterday: MoneySummary | null;
  loading: boolean;
  failed: boolean;
}

/** One business day's money summary (the owner-only endpoint MoneyPage uses), for from = to = day. */
function daySummary(day: string, signal: AbortSignal): Promise<MoneySummary> {
  return adminJson<MoneySummary>(`${apiUrl("/admin/money/summary")}?from=${day}&to=${day}`, { signal });
}

/** Today's and yesterday's money summaries (Asia/Baku), for the Bu gün tiles. Aborts on unmount. */
export function useTodaySales(reloadNonce: number): TodaySales {
  const [state, setState] = useState<TodaySales>({ today: null, yesterday: null, loading: true, failed: false });

  useEffect(() => {
    const controller = new AbortController();
    const today = bakuToday();
    // lastDays(2) runs from yesterday to today, so its `from` is yesterday.
    const yesterday = lastDays(2).from;
    setState((s) => ({ ...s, loading: true, failed: false }));
    Promise.all([daySummary(today, controller.signal), daySummary(yesterday, controller.signal)])
      .then(([t, y]) => {
        if (!controller.signal.aborted) setState({ today: t, yesterday: y, loading: false, failed: false });
      })
      .catch(() => {
        if (!controller.signal.aborted) setState({ today: null, yesterday: null, loading: false, failed: true });
      });
    return () => controller.abort();
  }, [reloadNonce]);

  return state;
}
