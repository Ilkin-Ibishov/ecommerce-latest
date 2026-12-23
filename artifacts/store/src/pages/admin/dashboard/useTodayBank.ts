import { useEffect, useState } from "react";
import { cashGet } from "@/components/admin/cash/cash-api";
import type { BankState } from "@/components/admin/money/money-api";

export interface TodayBankState {
  bank: BankState | null;
  loading: boolean;
  failed: boolean;
}

/** Loads /admin/bank for the owner's Today screen: missing commission-rate reminders (BR-19) and today's expected bank amount. */
export function useTodayBank(reloadNonce: number, enabled: boolean): TodayBankState {
  const [state, setState] = useState<TodayBankState>({ bank: null, loading: enabled, failed: false });

  useEffect(() => {
    if (!enabled) {
      setState({ bank: null, loading: false, failed: false });
      return;
    }
    const controller = new AbortController();
    setState((s) => ({ ...s, loading: true, failed: false }));
    cashGet<BankState>("/admin/bank", { signal: controller.signal })
      .then((bank) => {
        if (!controller.signal.aborted) setState({ bank, loading: false, failed: false });
      })
      .catch(() => {
        if (!controller.signal.aborted) setState({ bank: null, loading: false, failed: true });
      });
    return () => controller.abort();
  }, [reloadNonce, enabled]);

  return state;
}
