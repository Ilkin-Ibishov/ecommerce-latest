import type { DbHandle } from "./store-db";
import type { RawInboxEvent } from "./inbox";

/**
 * S4 AC14: a seller's till correction ("there are N") reaches the owner's inbox.
 * The correction is a stocktake_correction movement written by post_counter_sale with
 * reference_type 'counter_sale'; its actor is the seller and its delta is the units added.
 */
export async function fetchTillCorrectionEvents(admin: DbHandle, since: string): Promise<RawInboxEvent[]> {
  const { data, error } = await admin
    .from("stock_movements")
    .select("id, created_at, actor_id, quantity_delta, product_variants(sku)")
    .eq("reason", "stocktake_correction")
    .eq("reference_type", "counter_sale")
    .gte("created_at", since)
    .order("created_at", { ascending: false })
    .limit(50);
  if (error) throw new Error(error.message);

  return (data ?? []).map((m) => ({
    id: `till-correction-${m.id}`,
    kind: "till_correction" as const,
    time: m.created_at,
    actor_id: m.actor_id,
    actor_name: null,
    unread: false,
    sku: m.product_variants?.sku ?? null,
    units: Number(m.quantity_delta),
    link: "/admin/counter/sales",
  }));
}
