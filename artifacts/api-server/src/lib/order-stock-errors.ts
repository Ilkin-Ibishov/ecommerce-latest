/** One variant an order needs more of than is on hand at courier assignment (ST070 DETAIL, S4). */
export interface ShortOnHandItem {
  variant_id: string;
  sku: string | null;
  title: string | null;
  on_hand: number;
  needed: number;
}

/**
 * Parses the ST070 DETAIL that set_order_status raises: a JSON array of {variant_id, sku, title, on_hand, needed}.
 * Anything that does not read as that list yields an empty list, so the 409 still answers short_on_hand.
 */
export function shortOnHandItems(details: string | undefined): ShortOnHandItem[] {
  if (!details) return [];
  let parsed: unknown;
  try {
    parsed = JSON.parse(details);
  } catch {
    return [];
  }
  if (!Array.isArray(parsed)) return [];
  const items: ShortOnHandItem[] = [];
  for (const raw of parsed) {
    if (!raw || typeof raw !== "object") continue;
    const rec = raw as Record<string, unknown>;
    if (typeof rec.variant_id !== "string") continue;
    items.push({
      variant_id: rec.variant_id,
      sku: typeof rec.sku === "string" ? rec.sku : null,
      title: typeof rec.title === "string" ? rec.title : null,
      on_hand: Number(rec.on_hand),
      needed: Number(rec.needed),
    });
  }
  return items;
}
