export interface CartItem {
  product_id: string;
  slug: string;
  title: string;
  price: number;
  image: string | null;
  quantity: number;
}

export function isValidCartItem(item: unknown): item is CartItem {
  if (!item || typeof item !== "object") return false;
  const i = item as Record<string, unknown>;
  if (typeof i.product_id !== "string" || !i.product_id) return false;
  if (typeof i.slug !== "string" || !i.slug) return false;
  if (typeof i.title !== "string" || !i.title) return false;
  if (typeof i.price !== "number" || !Number.isFinite(i.price) || i.price <= 0) return false;
  if (typeof i.quantity !== "number" || !Number.isInteger(i.quantity) || i.quantity <= 0 || i.quantity > 99) return false;
  return true;
}

export function partitionCartItems(raw: unknown): { valid: CartItem[]; removedCount: number } {
  if (!Array.isArray(raw)) return { valid: [], removedCount: 0 };
  const valid = raw.filter(isValidCartItem);
  return { valid, removedCount: raw.length - valid.length };
}
