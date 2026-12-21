export interface Coupon {
  discount_type: "percentage" | "fixed";
  discount_value: number;
  min_order_amount: number | null;
}

export type DiscountResult =
  | { ok: true; discount_amount: number }
  | { ok: false; error: string; code: "coupon_min_order"; min_order_amount: number };

/**
 * `discountable` is the part of the subtotal a coupon may cut: gift box lines are left out (rules §11), while the
 * minimum order still counts the whole cart. A fixed coupon is capped at the discountable part.
 */
export function calculateDiscount(
  coupon: Coupon,
  subtotal: number,
  discountable: number = subtotal,
): DiscountResult {
  if (coupon.min_order_amount != null && subtotal < coupon.min_order_amount) {
    return {
      ok: false,
      error: `Minimum order amount of ${coupon.min_order_amount} AZN required`,
      code: "coupon_min_order",
      min_order_amount: coupon.min_order_amount,
    };
  }

  const base = Math.max(0, Math.min(discountable, subtotal));
  let discount: number;
  if (coupon.discount_type === "percentage") {
    discount = (base * coupon.discount_value) / 100;
  } else {
    discount = coupon.discount_value;
  }

  discount = Math.min(discount, base);
  discount = Math.round(discount * 100) / 100;

  return { ok: true, discount_amount: discount };
}
