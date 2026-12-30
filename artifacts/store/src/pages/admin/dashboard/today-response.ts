import type { AdminTodayResponse, OnboardingChecklist } from "@workspace/api-client-react";
import { heldRows, type CourierHeld } from "@/components/admin/cash/courier-held";
import type { CashBoxState } from "@/components/admin/cash/cash-api";
import type { BankState, MoneySummary } from "@/components/admin/money/money-api";
import { debtPlace, type MoneyPlaces } from "@/components/admin/money/money-places";
import { EMPTY_KPIS, type DashboardSummaryResponse } from "@/components/admin/dashboard/dashboard-summary";
import { lowStockOnlyCount } from "./queue-items";
import type { LowStockSignalVariant } from "./types";

export interface TodaySales {
  today: MoneySummary | null;
  yesterday: MoneySummary | null;
  loading: boolean;
  failed: boolean;
}

/**
 * GET /admin/today as the Today screen's blocks take it. A section that is null is hidden or left out; one also named
 * in `errors` shows its failure state. `requestFailed`: the whole request failed, so only a cached summary is kept.
 */
export function mapToday(data: AdminTodayResponse | undefined, loading: boolean, requestFailed: boolean) {
  const fresh = requestFailed ? undefined : data;
  const errors: readonly string[] = fresh?.errors ?? [];
  // The contract leaves these answers loose (the old routes' own schemas), so they are named here.
  const summary = data?.summary as unknown as DashboardSummaryResponse | null | undefined;
  const sales = fresh?.sales as unknown as { today: MoneySummary; yesterday: MoneySummary } | null | undefined;
  const places = fresh?.moneyPlaces;
  const couriers = places?.couriers as unknown as { held: CourierHeld[] } | null | undefined;
  const debts = places?.debts as unknown as Parameters<typeof debtPlace>[0] | null | undefined;
  const signals = fresh?.signals ?? null;
  const lowStockSignals = (signals?.low_stock ?? []) as LowStockSignalVariant[];
  const money: MoneyPlaces = {
    box: (places?.cashBox ?? null) as unknown as CashBoxState | null,
    bank: (places?.bank ?? null) as unknown as BankState | null,
    couriers: couriers ? { items: heldRows(couriers.held), complete: true } : null,
    debts: debts ? debtPlace(debts) : null,
  };
  const onboarding: OnboardingChecklist | null = data?.onboarding?.data ?? null;

  return {
    summaryFailed: errors.includes("summary"),
    kpis: { ...EMPTY_KPIS, ...summary?.kpis },
    recentOrders: summary?.recentOrders ?? [],
    signals: signals ? { ...signals, reorder_suggestions_count: signals.reorder_suggestions_count ?? null } : null,
    lowStockSignals,
    lowStockCount: signals ? lowStockOnlyCount(lowStockSignals) : null,
    signalsFailed: requestFailed || errors.includes("signals"),
    agedOrderHoldsCount: fresh?.agedHolds?.total ?? 0,
    sales: {
      today: sales?.today ?? null,
      yesterday: sales?.yesterday ?? null,
      loading,
      failed: requestFailed || errors.includes("sales"),
    } satisfies TodaySales,
    places: money,
    onboarding,
  };
}
