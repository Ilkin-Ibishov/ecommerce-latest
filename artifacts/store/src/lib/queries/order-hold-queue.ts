import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@workspace/supabase-types";

// #441: which open orders a stock change leaves without stock. The view order_hold_queue lists the active holds in
// the order units go out (the oldest order first, deposits and cart holds competing by their own time), with
// held_before = what the holds ahead of each one take. For any on hand N a hold is covered for
// min(quantity, max(N - held_before, 0)) units. Read-only: posting still decides in the database.

type QueueView = Database["public"]["Views"]["order_hold_queue"]["Row"];
export type HoldQueueRow = Pick<QueueView, "variant_id" | "order_id" | "quantity" | "held_before" | "on_hand">;

const COLUMNS = "variant_id, order_id, quantity, held_before, on_hand";

/**
 * A planned change of one variant's on hand: `delta` (a write-off, a stocktake line), or `holdUnitsTaken`, the
 * reserved units a till sale takes after the free ones (its on hand drops to what the holds keep minus these).
 */
export type OnHandChange = { variant_id: string; delta?: number; holdUnitsTaken?: number };

export async function getHoldQueue(
  client: SupabaseClient<Database>,
  by: { variantIds: string[] } | { productId: string },
): Promise<HoldQueueRow[]> {
  let query = client.from("order_hold_queue").select(COLUMNS);
  if ("productId" in by) query = query.eq("product_id", by.productId);
  else {
    if (by.variantIds.length === 0) return [];
    query = query.in("variant_id", by.variantIds);
  }
  const { data, error } = await query;
  if (error) throw error;
  return data ?? [];
}

const shortOf = (quantity: number, heldBefore: number, onHand: number) =>
  quantity - Math.min(quantity, Math.max(onHand - heldBefore, 0));

/** Orders that the changes leave with more units short than now, oldest first. Other variants keep their on hand. */
export function ordersLeftShort(rows: HoldQueueRow[], changes: OnHandChange[]): string[] {
  const byVariant = new Map(changes.map((c) => [c.variant_id, c]));
  const reserved = new Map<string, number>();
  for (const r of rows) reserved.set(r.variant_id, (reserved.get(r.variant_id) ?? 0) + Number(r.quantity));

  const sorted = [...rows].sort((a, b) => Number(a.held_before ?? 0) - Number(b.held_before ?? 0));
  const before = new Map<string, number>();
  const after = new Map<string, number>();
  for (const r of sorted) {
    if (!r.order_id) continue;
    const quantity = Number(r.quantity);
    const heldBefore = Number(r.held_before ?? 0);
    const onHand = Number(r.on_hand);
    const change = byVariant.get(r.variant_id);
    let onHandAfter = onHand;
    if (change?.delta !== undefined) onHandAfter = onHand + change.delta;
    else if (change?.holdUnitsTaken !== undefined) {
      onHandAfter = Math.min(onHand, reserved.get(r.variant_id) ?? 0) - change.holdUnitsTaken;
    }
    before.set(r.order_id, (before.get(r.order_id) ?? 0) + shortOf(quantity, heldBefore, onHand));
    after.set(r.order_id, (after.get(r.order_id) ?? 0) + shortOf(quantity, heldBefore, onHandAfter));
  }
  return [...after.keys()].filter((id) => (after.get(id) ?? 0) > (before.get(id) ?? 0));
}

/** The short order number staff see on the order list ("#1A2B3C4D"). */
export const shortOrderLabel = (orderId: string) => `#${orderId.slice(0, 8).toUpperCase()}`;
