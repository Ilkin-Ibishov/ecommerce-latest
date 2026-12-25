import type { DbHandle } from "./store-db";
import { scheduleOf, type OrderSchedule } from "./delivery-time";

// Stock audit AR-13: the answer to a retried order. The order id comes from the Idempotency-Key (lib/idempotency.ts),
// so a retry finds the first attempt's order by id. The same user and the same total replay the first answer;
// anything else is a different request under a reused key.

export type OrderReplay =
  | { kind: "none" }
  | { kind: "replay"; body: { success: true; orderId: string; order_number: number | null; total: number; delivery_fee: number | null; replayed: true } & OrderSchedule }
  | { kind: "conflict"; body: { error: "idempotency_conflict" } };

export async function findOrderReplay(
  db: DbHandle,
  orderId: string,
  userId: string,
  total: number,
): Promise<OrderReplay> {
  const { data, error } = await db
    .from("orders")
    .select("id, order_number, user_id, total_azn, delivery_fee_azn, promised_from, promised_to, delivery_time_choice, delivery_slot_start, delivery_slot_end")
    .eq("id", orderId)
    .maybeSingle();
  if (error) throw error;
  if (!data) return { kind: "none" };
  const row = data as { id: string; order_number: number | null; user_id: string; total_azn: number | string; delivery_fee_azn: number | string | null } & Partial<OrderSchedule>;
  if (row.user_id !== userId || Number(row.total_azn) !== Number(total)) {
    return { kind: "conflict", body: { error: "idempotency_conflict" } };
  }
  return {
    kind: "replay",
    body: {
      success: true,
      orderId: row.id,
      order_number: row.order_number ?? null,
      total: Number(row.total_azn),
      delivery_fee: row.delivery_fee_azn === null ? null : Number(row.delivery_fee_azn),
      replayed: true,
      ...scheduleOf(row),
    },
  };
}
