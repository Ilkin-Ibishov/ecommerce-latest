/**
 * Order delivery and totals pricing (spec §7, delivery-cost note §5).
 * Pure, no I/O: shared between storefront and Express API server.
 * All arithmetic in whole qəpik.
 */

export interface DeliverySettings {
  delivery_fee_azn: number | null;
  free_delivery_threshold_azn: number | null;
}

export type DeliveryQuote =
  | null
  | {
      fee: number;
      remaining: number | null;
    };

const toQ = (azn: number) => Math.round(azn * 100);
const toAzn = (q: number) => q / 100;

/**
 * Computes delivery quote based on goods subtotal (coupon ignored) and shop settings.
 * Returns null when delivery fee is not known at checkout (setting is null).
 * Otherwise returns fee (0 when threshold is reached) and remaining amount to threshold.
 */
export function quoteDelivery(
  goodsSubtotal: number,
  settings: DeliverySettings,
): DeliveryQuote {
  if (settings.delivery_fee_azn === null || settings.delivery_fee_azn === undefined) {
    return null;
  }

  const feeQ = toQ(settings.delivery_fee_azn);
  const subtotalQ = toQ(goodsSubtotal);
  const thresholdQ =
    settings.free_delivery_threshold_azn !== null &&
    settings.free_delivery_threshold_azn !== undefined
      ? toQ(settings.free_delivery_threshold_azn)
      : null;

  if (feeQ <= 0 || subtotalQ <= 0) {
    return {
      fee: 0,
      remaining:
        feeQ > 0 && thresholdQ !== null && subtotalQ < thresholdQ
          ? toAzn(thresholdQ - Math.max(0, subtotalQ))
          : null,
    };
  }

  if (thresholdQ !== null) {
    if (subtotalQ >= thresholdQ) {
      return { fee: 0, remaining: null };
    }
    return {
      fee: toAzn(feeQ),
      remaining: toAzn(thresholdQ - subtotalQ),
    };
  }

  return {
    fee: toAzn(feeQ),
    remaining: null,
  };
}

/**
 * Computes goods total (subtotal - discount) in whole qəpik.
 */
export function goodsTotal(subtotal: number, discount: number): number {
  const subtotalQ = toQ(subtotal);
  const discountQ = toQ(discount);
  return toAzn(Math.max(0, subtotalQ - discountQ));
}

/**
 * Computes order total (subtotal - discount + delivery fee) in whole qəpik.
 */
export function orderTotal(subtotal: number, discount: number, fee: number): number {
  const subtotalQ = toQ(subtotal);
  const discountQ = toQ(discount);
  const feeQ = toQ(fee);
  return toAzn(Math.max(0, subtotalQ - discountQ) + feeQ);
}

/** A store delivery method as the fee rule needs it (S10, design note s10-delivery §2). */
export interface MethodFeeRule {
  price: number;
  free_over: number | null;
}

/**
 * The fee of a delivery method (S10): the method's price, or 0 once the goods after discount reach its "free over"
 * amount. Mirrors the database's delivery_fee_for, which stays the authority.
 */
export function methodDeliveryFee(method: MethodFeeRule, goodsAfterDiscount: number): number {
  const freeOver = method.free_over;
  if (freeOver !== null && freeOver !== undefined && toQ(goodsAfterDiscount) >= toQ(freeOver)) return 0;
  return toAzn(toQ(method.price));
}

/** How much more the goods need before a method's delivery is free; null when it already is or never is. */
export function methodFreeRemaining(method: MethodFeeRule, goodsAfterDiscount: number): number | null {
  if (method.free_over === null || method.free_over === undefined || toQ(method.price) <= 0) return null;
  const gap = toQ(method.free_over) - toQ(goodsAfterDiscount);
  return gap > 0 ? toAzn(gap) : null;
}
