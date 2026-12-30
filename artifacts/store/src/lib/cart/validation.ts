export interface CartItem {
  product_id: string;
  variant_id?: string | null;
  variant_label?: string | null;
  slug: string;
  title: string;
  price: number;
  /** Compare-at price before sale, display-only in cart UI when greater than `price`. */
  original_price?: number | null;
  image: string | null;
  quantity: number;
}

/** Stable line key for cart state/UI; falls back to `product_id` for legacy variant-less entries. */
export const cartItemKey = (item: Pick<CartItem, "product_id" | "variant_id">): string =>
  item.variant_id ? `${item.product_id}:${item.variant_id}` : item.product_id;

export function isValidCartItem(item: unknown): item is CartItem {
  if (!item || typeof item !== "object") return false;
  const i = item as Record<string, unknown>;
  if (typeof i.product_id !== "string" || !i.product_id) return false;
  if (i.variant_id !== undefined && i.variant_id !== null && typeof i.variant_id !== "string") return false;
  if (i.variant_label !== undefined && i.variant_label !== null && typeof i.variant_label !== "string") return false;
  if (typeof i.slug !== "string" || !i.slug) return false;
  if (typeof i.title !== "string" || !i.title) return false;
  if (typeof i.price !== "number" || !Number.isFinite(i.price) || i.price <= 0) return false;
  if (i.original_price !== undefined && i.original_price !== null && (typeof i.original_price !== "number" || !Number.isFinite(i.original_price) || i.original_price < 0)) return false;
  if (typeof i.quantity !== "number" || !Number.isInteger(i.quantity) || i.quantity <= 0 || i.quantity > 99) return false;
  return true;
}

export function partitionCartItems(raw: unknown): { valid: CartItem[]; removedCount: number } {
  if (!Array.isArray(raw)) return { valid: [], removedCount: 0 };
  const valid = raw.filter(isValidCartItem);
  return { valid, removedCount: raw.length - valid.length };
}
