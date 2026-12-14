// S13 gift boxes: pure numbers the box screens show (spec AC 3, 14). The database decides; these only read.

export interface BoxPart {
  variant_id: string;
  quantity: number;
  track_stock: boolean;
  /** List price of one unit of the part. */
  price: number;
}

/** Most boxes the free stock of the stocked parts allows (services never limit). null when no part is stocked. */
export function maxBoxes(parts: BoxPart[], available: Map<string, number | null>): number | null {
  let max: number | null = null;
  for (const p of parts) {
    if (!p.track_stock) continue;
    const free = Math.max(0, available.get(p.variant_id) ?? 0);
    const n = Math.floor(free / p.quantity);
    max = max === null ? n : Math.min(max, n);
  }
  return max;
}

/** Boxes a batch can still make from what it holds per stocked part. */
export function batchPossible(parts: BoxPart[], held: Map<string, number>): number {
  let possible: number | null = null;
  for (const p of parts) {
    if (!p.track_stock) continue;
    const n = Math.floor((held.get(p.variant_id) ?? 0) / p.quantity);
    possible = possible === null ? n : Math.min(possible, n);
  }
  return possible ?? 0;
}

/** What the parts cost bought one by one, and how much the box saves (never below 0), in AZN. */
export function boughtSeparately(parts: BoxPart[], boxPrice: number): { total: number; saving: number } {
  const totalQ = parts.reduce((s, p) => s + Math.round(p.price * 100) * p.quantity, 0);
  return { total: totalQ / 100, saving: Math.max(0, totalQ - Math.round(boxPrice * 100)) / 100 };
}
