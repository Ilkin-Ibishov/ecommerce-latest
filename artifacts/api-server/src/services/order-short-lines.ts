import type { OrderDb } from "./order-quote";

// S9 (rules §4, audit finding 4): when a phone order or an edit asks for more than is free, staff tell the customer
// which goods are short. This names every short line with what is needed and what is free. Reads only; the database
// still decides (place_manual_order / edit_order take the holds and refuse with ST014 when short).

export type WantedLine = { variant_id: string | null; quantity: number; title: string };
export type ShortLine = { variant_id: string; title: string; needed: number; available: number };

/**
 * Lines whose variant has less free stock than the line asks for (several lines of one variant add up). With
 * orderItemIds (an edit), that order's own active holds count as free, since the edit releases them first.
 * available_quantity is never below 0, so a line keeps the units its order held even when on hand fell below the
 * holds, as edit_order does (#488).
 * A variant that does not track stock (available null) is never short.
 */
export async function shortLines(db: OrderDb, wanted: WantedLine[], orderItemIds: string[] = []): Promise<ShortLine[]> {
  const needed = new Map<string, { quantity: number; title: string }>();
  for (const l of wanted) {
    if (!l.variant_id) continue;
    const prev = needed.get(l.variant_id);
    needed.set(l.variant_id, { quantity: (prev?.quantity ?? 0) + l.quantity, title: prev?.title ?? l.title });
  }
  if (needed.size === 0) return [];
  const ids = [...needed.keys()];
  const { data: avail, error } = await db
    .from("product_variant_availability")
    .select("variant_id, available_quantity")
    .in("variant_id", ids);
  if (error || !avail) return [];
  const own = new Map<string, number>();
  if (orderItemIds.length > 0) {
    const { data: holds } = await db
      .from("reservations")
      .select("variant_id, quantity")
      .in("order_item_id", orderItemIds)
      .eq("status", "active");
    for (const h of holds ?? []) own.set(h.variant_id, (own.get(h.variant_id) ?? 0) + Number(h.quantity));
  }
  const short: ShortLine[] = [];
  for (const row of avail) {
    if (!row.variant_id || row.available_quantity === null) continue;
    const want = needed.get(row.variant_id);
    if (!want) continue;
    const free = Number(row.available_quantity) + (own.get(row.variant_id) ?? 0);
    if (free < want.quantity) {
      short.push({ variant_id: row.variant_id, title: want.title, needed: want.quantity, available: Math.max(free, 0) });
    }
  }
  return short;
}
