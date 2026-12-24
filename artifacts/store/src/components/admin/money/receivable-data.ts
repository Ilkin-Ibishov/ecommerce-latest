import { useEffect, useState } from "react";
import { cashGet } from "../cash/cash-api";
import { fetchCourierHeld, type CourierHeld } from "../cash/courier-held";
import type { TillCustomer } from "../counter/till-customers";

// "Alınacaq pul" (Pul v2, docs/design-notes/pul-v2.md): the money that is the shop's but not in hand yet, read from the
// existing routes. Each part fails alone and is then left out (null), never shown as 0.
export interface CourierCash { courier_id: string; full_name: string; phone: string | null; balance?: number }
export interface DebtsState { items: TillCustomer[]; open_debt: number; cap_enabled: boolean; cap_amount: number }
export interface Receivable {
  couriers: CourierCash[] | null;
  held: { items: CourierHeld[]; complete: boolean } | null;
  debts: DebtsState | null;
}

export const EMPTY_RECEIVABLE: Receivable = { couriers: null, held: null, debts: null };

/** `seesMoney` (money.view): only then the API answers what each courier holds and owes. */
export async function fetchReceivable(seesMoney: boolean): Promise<Receivable> {
  const [couriers, held, debts] = await Promise.allSettled([
    cashGet<{ items: CourierCash[] }>("/admin/couriers/cash"),
    seesMoney ? fetchCourierHeld() : Promise.reject(new Error("not shown")),
    cashGet<DebtsState>("/admin/counter/debts"),
  ]);
  return {
    couriers: couriers.status === "fulfilled" ? couriers.value.items : null,
    held: held.status === "fulfilled" ? held.value : null,
    debts: debts.status === "fulfilled" ? debts.value : null,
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
