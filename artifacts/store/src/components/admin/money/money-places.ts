import { keepPreviousData } from "@tanstack/react-query";
import { useAdminQuery } from "@/lib/hooks/useAdminQuery";
import { cashGet, type CashBoxState } from "../cash/cash-api";
import { fetchCourierHeld, type CourierHeld } from "../cash/courier-held";
import type { TillCustomer } from "../counter/till-customers";
import type { BankState } from "./money-api";

// Pul v2 (docs/design-notes/pul-v2.md): where the owner's money is right now. One load feeds both "Pul haradadır" and
// "Sizdən gözləyir" on the money page, and the same block on "Bu gün". Each part fails alone: a seller without the
// bank's key still sees the till, and a part that did not load is left out, never shown as 0.
export interface MoneyPlaces {
  box: CashBoxState | null;
  bank: BankState | null;
  couriers: { items: CourierHeld[]; complete: boolean } | null;
  debts: { items: TillCustomer[]; open_debt: number } | null;
}

export const EMPTY_PLACES: MoneyPlaces = { box: null, bank: null, couriers: null, debts: null };

/** The open-debts answer as the places keep it. */
export function debtPlace(v: { items?: TillCustomer[]; open_debt?: number }): NonNullable<MoneyPlaces["debts"]> {
  return { items: v.items ?? [], open_debt: Number(v.open_debt ?? 0) };
}

export async function fetchMoneyPlaces(): Promise<MoneyPlaces> {
  const [box, bank, couriers, debts] = await Promise.allSettled([
    cashGet<CashBoxState>("/admin/cash/box"),
    cashGet<BankState>("/admin/bank"),
    fetchCourierHeld(),
    cashGet<{ items?: TillCustomer[]; open_debt?: number }>("/admin/counter/debts"),
  ]);
  return {
    box: box.status === "fulfilled" ? box.value : null,
    bank: bank.status === "fulfilled" ? bank.value : null,
    couriers: couriers.status === "fulfilled" ? couriers.value : null,
    debts: debts.status === "fulfilled" ? debtPlace(debts.value) : null,
  };
}

/** Loads the places again whenever `refresh` changes (a saved expense, a bank payout, a reload). */
export function useMoneyPlaces(refresh: unknown, enabled = true): MoneyPlaces {
  const { query } = useAdminQuery<MoneyPlaces>({
    queryKey: ["admin", "money-places", refresh],
    queryFn: fetchMoneyPlaces,
    placeholderData: keepPreviousData,
    // Money: read again on every visit; the cached value shows meanwhile.
    staleTime: 0,
    enabled,
  });
  return query.data ?? EMPTY_PLACES;
}
