import type { CartItem } from "./validation";
import { isRecord } from "@/lib/safe-storage";

// S13: the cart lines sent with a coupon check, so the server leaves gift box lines out of the discount.
export const couponItems = (items: CartItem[]) =>
  items.map((i) => ({ product_id: i.product_id, line_total: Math.round(i.price * i.quantity * 100) / 100 }));

/** Where the cart drawer leaves an applied coupon for the checkout (one key for both, #776). */
export const PROMO_STORAGE_KEY = "ilk_promo";

export interface StoredPromo {
  code: string;
  discount_amount: number;
  description?: string;
}

export const isStoredPromo = (v: unknown): v is StoredPromo =>
  isRecord(v) && typeof v.code === "string" && v.code !== "" && Number.isFinite(v.discount_amount) &&
  (v.description === undefined || v.description === null || typeof v.description === "string");
