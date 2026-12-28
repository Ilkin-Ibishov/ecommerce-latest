import { randomUUID } from "node:crypto";
import type { TestStore } from "../../../api-server/tests/helpers/test-store";
import type { AuthSession } from "../../../api-server/tests/helpers/auth";
import { apiOk } from "./journey-store";

/**
 * Money steps for journey E2E (rules §5, §6) done through the API: till sales rung up at the counter and blind
 * closes of the cash box. The till's payment methods and the box's start are in journey-counter.ts.
 */

/** Gives a journey user a display name, so lists show "Recorded by <name>" instead of a dash. */
export async function nameUser(store: TestStore, session: AuthSession, fullName: string): Promise<void> {
  const { error } = await store.db.from("users").update({ full_name: fullName }).eq("id", session.userId);
  if (error) throw new Error(`[nameUser] ${error.message}`);
}

export interface TillLine { variant_id: string; quantity: number; price: number }
export interface TillSale { id: string; sale_number: number; total: number; method: "cash" | "card" }

const cents = (n: number) => Math.round(n * 100);

/** Rings up a posted till sale as `cashier`, paid in full by one method, at each line's list price. */
export async function counterSale(
  store: TestStore, cashier: AuthSession, lines: TillLine[], method: "cash" | "card",
): Promise<TillSale> {
  const total = lines.reduce((sum, l) => sum + cents(l.price) * l.quantity, 0) / 100;
  const body = await apiOk<{ id: string; sale_number: number; status: string }>(store, cashier, "POST", "/admin/counter/sales", {
    id: randomUUID(), sold_at: new Date().toISOString(), payment_method: method, displayed_total: total,
    lines: lines.map((l) => ({ variant_id: l.variant_id, quantity: l.quantity, charged_unit_price: l.price })),
  });
  if (body.status !== "posted") throw new Error(`[counterSale] sale ${body.sale_number} is ${body.status}`);
  return { id: body.id, sale_number: body.sale_number, total, method };
}

/** Sums sale totals to the qəpik, so 24.70 + 37.85 is 62.55 and not 62.550000000000004. */
export function sumAzn(amounts: number[]): number {
  return amounts.reduce((sum, a) => sum + cents(a), 0) / 100;
}

/** Notes and coins that add up to `amount` (100, 1 AZN notes and qəpik coins), as a counts map for the cash API. */
export function countsFor(amount: number): Record<string, number> {
  const c = cents(amount);
  const out: Record<string, number> = { "100": Math.floor(c / 10000), "1": Math.floor((c % 10000) / 100), "0.01": c % 100 };
  return Object.fromEntries(Object.entries(out).filter(([, n]) => n > 0));
}

/** A blind close through the API (rules §6): count, recount when it differs, close keeping all of it. */
export async function blindClose(store: TestStore, closer: AuthSession, counted: number, reason: string) {
  const box = await apiOk<{ period_close_id: string }>(store, closer, "GET", "/admin/cash/box", undefined, 200);
  const first = await apiOk<{ difference: number }>(store, closer, "POST", "/admin/cash/counts", { counts: countsFor(counted) });
  if (first.difference !== 0) await apiOk(store, closer, "POST", "/admin/cash/counts", { counts: countsFor(counted) });
  const close = await apiOk<{ id: string; needs_owner: boolean; difference: number }>(store, closer, "POST", "/admin/cash/closes", {
    period_close_id: box.period_close_id, kept_amount: counted, ...(first.difference !== 0 ? { reason } : {}),
  });
  return { ...close, period_close_id: box.period_close_id };
}

/** The store's newest cash close row (never a start), as the owner's history reads it. */
export async function lastClose(store: TestStore) {
  const { data, error } = await store.db.from("cash_closes")
    .select("id, prev_close_id, needs_owner, approved_at, approved_by, difference, counted_amount, expected_amount, closed_by")
    .eq("store_id", store.id).eq("kind", "close").order("closed_at", { ascending: false }).limit(1).single();
  if (error || !data) throw new Error(`[lastClose] ${error?.message}`);
  return data;
}
