import type { CartItem } from "./validation";

// S13: the cart lines sent with a coupon check, so the server leaves gift box lines out of the discount.
export const couponItems = (items: CartItem[]) =>
  items.map((i) => ({ product_id: i.product_id, line_total: Math.round(i.price * i.quantity * 100) / 100 }));
