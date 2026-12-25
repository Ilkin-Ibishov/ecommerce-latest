import type { DbHandle } from "./store-db";

/**
 * #715: an order's running number per store ("#1001"). Most reads select `order_number` with the order; these load it
 * for rows that come from a view or a database function that does not carry it.
 */
export async function orderNumbersById(db: DbHandle, ids: Array<string | null | undefined>): Promise<Map<string, number>> {
  const wanted = [...new Set(ids.filter((id): id is string => typeof id === "string" && id.length > 0))];
  const map = new Map<string, number>();
  if (wanted.length === 0) return map;
  const { data, error } = await db.from("orders").select("id, order_number").in("id", wanted);
  if (error) throw error;
  for (const row of data ?? []) map.set(row.id, Number(row.order_number));
  return map;
}

/** The number of one order, or null when it cannot be read. */
export async function loadOrderNumber(db: DbHandle, orderId: string): Promise<number | null> {
  const { data } = await db.from("orders").select("order_number").eq("id", orderId).maybeSingle();
  return data?.order_number ?? null;
}
