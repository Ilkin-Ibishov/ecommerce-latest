import { cashGet } from "./cash-api";
import type { SettleOrder } from "./CourierOrdersTable";

export interface CourierHeld { courier_id: string; full_name: string; total: number; orders: number }

/**
 * What each courier holds for delivered orders not yet handed over (Pul audit 2026-12-24: on test two couriers held
 * 8 000 AZN that no page showed). One call per courier to the hand-over list; a shop has a handful of couriers.
 * A courier whose list fails is left out, so a total is never shown from half the data without the caller knowing.
 */
export async function fetchCourierHeld(): Promise<{ items: CourierHeld[]; complete: boolean }> {
  const { items } = await cashGet<{ items: { courier_id: string; full_name: string }[] }>("/admin/couriers/cash");
  const lists = await Promise.allSettled(items.map((c) =>
    cashGet<{ items: SettleOrder[] }>(`/admin/couriers/${c.courier_id}/orders-to-settle`)));
  const held: CourierHeld[] = [];
  lists.forEach((r, i) => {
    if (r.status !== "fulfilled") return;
    const cents = r.value.items.reduce((sum, o) => sum + Math.round(Number(o.due) * 100), 0);
    if (r.value.items.length > 0) held.push({ ...items[i], total: cents / 100, orders: r.value.items.length });
  });
  return { items: held.sort((a, b) => b.total - a.total), complete: lists.every((r) => r.status === "fulfilled") };
}
