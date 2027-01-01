import { useEffect, useState } from "react";
import { cashGet } from "../cash/cash-api";
import { fetchCourierHeld, type CourierHeld } from "../cash/courier-held";
import type { TillCustomer } from "../counter/till-customers";

// "Alınacaq pul" (Pul v2, docs/design-notes/pul-v2.md): the money that is the shop's but not in hand yet, read from the
// existing routes. Each part fails alone and is then left out (null), never shown as 0.
export const DEFAULT_COURIER_DEBT_LIMIT = 200;

export interface CourierCash { courier_id: string; full_name: string; phone: string | null; balance?: number }
export interface CourierHandoverItem {
  id: string;
  status: "waiting_owner" | "confirmed" | "reopened";
  expected_cash: number;
  cash_amount: number;
  card_amount: number;
  courier: { id: string; full_name: string } | null;
}
export interface DebtsState { items: TillCustomer[]; open_debt: number; cap_enabled: boolean; cap_amount: number }
export interface Receivable {
  couriers: CourierCash[] | null;
  held: { items: CourierHeld[]; complete: boolean } | null;
  debts: DebtsState | null;
  courierDebtLimit: number;
  waitingHandovers: CourierHandoverItem[] | null;
}

export const EMPTY_RECEIVABLE: Receivable = {
  couriers: null,
  held: null,
  debts: null,
  courierDebtLimit: DEFAULT_COURIER_DEBT_LIMIT,
  waitingHandovers: null,
};

/** `seesMoney` (money.view): only then the API answers what each courier holds and owes. */
export async function fetchReceivable(seesMoney: boolean): Promise<Receivable> {
  const [couriers, held, debts, settings, handovers] = await Promise.allSettled([
    cashGet<{ items: CourierCash[] }>("/admin/couriers/cash"),
    seesMoney ? fetchCourierHeld() : Promise.reject(new Error("not shown")),
    cashGet<DebtsState>("/admin/counter/debts"),
    cashGet<{ courier_debt_limit?: number }>("/admin/counter/settings"),
    seesMoney ? cashGet<{ items: CourierHandoverItem[] }>("/admin/courier-handovers?status=waiting_owner") : Promise.reject(new Error("not shown")),
  ]);
  const rawLimit = settings.status === "fulfilled" ? Number(settings.value?.courier_debt_limit) : NaN;
  const courierDebtLimit = Number.isFinite(rawLimit) && rawLimit >= 0 ? rawLimit : DEFAULT_COURIER_DEBT_LIMIT;
  return {
    couriers: couriers.status === "fulfilled" ? couriers.value.items : null,
    held: held.status === "fulfilled" ? held.value : null,
    debts: debts.status === "fulfilled" ? debts.value : null,
    courierDebtLimit,
    waitingHandovers: handovers.status === "fulfilled" ? handovers.value.items : null,
  };
}

export function useReceivable(seesMoney: boolean): { data: Receivable; loading: boolean } {
  const [data, setData] = useState<Receivable>(EMPTY_RECEIVABLE);
  const [loading, setLoading] = useState(true);
  useEffect(() => {
    let live = true;
    fetchReceivable(seesMoney).then((r) => { if (live) setData(r); }).finally(() => { if (live) setLoading(false); });
    return () => { live = false; };
  }, [seesMoney]);
  return { data, loading };
}

/** Couriers short at a hand-over who have not paid it back (courier_cash_debts.balance), biggest first. */
export function courierShortfalls(couriers: CourierCash[] | null): CourierCash[] {
  return (couriers ?? []).filter((c) => Number(c.balance ?? 0) > 0).sort((a, b) => Number(b.balance) - Number(a.balance));
}

export function isCourierOverLimit(balance: number | undefined, limit: number): boolean {
  return Number(balance ?? 0) > limit;
}

/** Per-courier cash vs terminal card totals from non-reopened handovers (exact cents). */
export function courierTerminalBreakdown(handovers: CourierHandoverItem[] | null): Map<string, { cash: number; card: number }> {
  const totals = new Map<string, { cashCents: number; cardCents: number }>();
  for (const h of handovers ?? []) {
    if (h.status === "reopened" || !h.courier?.id) continue;
    const prev = totals.get(h.courier.id) ?? { cashCents: 0, cardCents: 0 };
    totals.set(h.courier.id, {
      cashCents: prev.cashCents + Math.round(Number(h.cash_amount ?? 0) * 100),
      cardCents: prev.cardCents + Math.round(Number(h.card_amount ?? 0) * 100),
    });
  }
  const out = new Map<string, { cash: number; card: number }>();
  for (const [id, v] of totals) {
    out.set(id, { cash: v.cashCents / 100, card: v.cardCents / 100 });
  }
  return out;
}
