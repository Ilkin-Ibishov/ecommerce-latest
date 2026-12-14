import type { CartLine, CounterBundle } from "./types";

/**
 * The cart lines a bundle adds at the till. Each line takes the available units the bundles endpoint returns
 * (on hand minus active reservations) and the reserved units that leaves, so the reserved-units warning and
 * confirm (AC 13, till-checks.ts) apply to a bundle as to an item from the lookup (S4 audit finding 2).
 * An item that tracks no stock has no available figure and nothing reserved.
 */
export function bundleCartLines(b: CounterBundle, newKey: () => string): CartLine[] {
  return b.lines.map((l) => {
    const tracked = l.track_stock !== false;
    const available = tracked ? (l.available ?? l.on_hand) : null;
    return {
      key: newKey(), variant_id: l.variant_id, title: l.title, options: "", quantity: l.quantity,
      unit_price: l.price, list_price: l.price, on_hand: l.on_hand, available,
      reserved_quantity: available === null ? 0 : Math.max(0, l.on_hand - available), reservations: [], bundle_id: b.id,
    };
  });
}
