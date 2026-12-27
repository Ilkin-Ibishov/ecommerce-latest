export interface CartEntry {
  product_id: string;
  variant_id?: string | null;
  quantity: number;
}

export interface MergeResult {
  mergedCart: CartEntry[];
  itemsMerged: number;
}

export const MAX_QUANTITY = 99;

export const cartEntryKey = (item: Pick<CartEntry, "product_id" | "variant_id">): string =>
  item.variant_id ? `${item.product_id}:${item.variant_id}` : item.product_id;

export function mergeGuestCart(
  userCart: CartEntry[],
  guestCart: CartEntry[],
): MergeResult {
  const result = new Map<string, CartEntry>();
  for (const item of userCart) {
    const key = cartEntryKey(item);
    const prev = result.get(key);
    result.set(key, {
      product_id: item.product_id,
      ...(item.variant_id ? { variant_id: item.variant_id } : {}),
      quantity: Math.min((prev?.quantity ?? 0) + item.quantity, MAX_QUANTITY),
    });
  }

  let itemsMerged = 0;

  for (const guestItem of guestCart) {
    const key = cartEntryKey(guestItem);
    const existing = result.get(key);
    result.set(key, {
      product_id: guestItem.product_id,
      ...(guestItem.variant_id ? { variant_id: guestItem.variant_id } : {}),
      quantity: Math.min((existing?.quantity ?? 0) + guestItem.quantity, MAX_QUANTITY),
    });
    itemsMerged++;
  }

  return {
    mergedCart: Array.from(result.values()),
    itemsMerged,
  };
}
