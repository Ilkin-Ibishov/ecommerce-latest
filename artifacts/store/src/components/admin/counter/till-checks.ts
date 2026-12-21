import type { CartLine } from "./types";

// S4 till checks (rules 03-stock.md §3). Pure, so the cart, the checkout and the payload agree.

/** Units of each variant in the cart, all its lines together. */
export function cartQuantityByVariant(lines: CartLine[]): Map<string, number> {
  const qty = new Map<string, number>();
  for (const l of lines) qty.set(l.variant_id, (qty.get(l.variant_id) ?? 0) + l.quantity);
  return qty;
}

/**
 * The line that may carry "I counted, there are N": the first plain (not bundle) line of a tracked
 * variant whose cart quantity is above on hand and that has no reserved units. One per variant.
 */
export function correctableLineKeys(lines: CartLine[]): Set<string> {
  const qty = cartQuantityByVariant(lines);
  const keys = new Set<string>();
  const seen = new Set<string>();
  for (const l of lines) {
    if (seen.has(l.variant_id)) continue;
    seen.add(l.variant_id);
    const tracked = l.available !== null;
    if (tracked && !l.bundle_id && l.reserved_quantity === 0 && (qty.get(l.variant_id) ?? 0) > l.on_hand) keys.add(l.key);
  }
  return keys;
}

/** A count is valid when whole, above on hand and at most the cart's quantity of that variant. */
export function isValidCount(n: number, onHand: number, cartQuantity: number): boolean {
  return Number.isInteger(n) && n > onHand && n <= cartQuantity;
}

/** The counted_quantity to send for each line key: only on a correctable line with a valid count. */
export function countsToSend(lines: CartLine[]): Map<string, number> {
  const qty = cartQuantityByVariant(lines);
  const ok = correctableLineKeys(lines);
  const out = new Map<string, number>();
  for (const l of lines) {
    const n = l.counted_quantity;
    if (n != null && ok.has(l.key) && isValidCount(n, l.on_hand, qty.get(l.variant_id) ?? 0)) out.set(l.key, n);
  }
  return out;
}

export interface ReservedTake {
  variant_id: string;
  title: string;
  units: number;
  /** The cart's whole quantity of the variant: what the sale takes off on hand (#441 names the orders it leaves short). */
  quantity: number;
}

/**
 * Variants whose cart quantity eats into reserved units: more than available, with units reserved.
 * The till needs the seller's confirm before payment for these (AC 13).
 */
export function reservedTakes(lines: CartLine[]): ReservedTake[] {
  const qty = cartQuantityByVariant(lines);
  const out: ReservedTake[] = [];
  const seen = new Set<string>();
  for (const l of lines) {
    if (seen.has(l.variant_id) || l.available === null || l.reserved_quantity <= 0) continue;
    seen.add(l.variant_id);
    const total = qty.get(l.variant_id) ?? 0;
    const units = Math.min(total - Math.max(l.available, 0), l.reserved_quantity);
    if (units > 0) out.push({ variant_id: l.variant_id, title: l.title, units, quantity: total });
  }
  return out;
}

/** A key for what the seller confirmed; a changed cart needs a new confirm. */
export const reservedTakesSignature = (takes: ReservedTake[]) =>
  takes.map((r) => `${r.variant_id}:${r.units}`).sort().join("|");
