import type { TranslationKey } from "@/lib/i18n/messages";
import { fill } from "@/lib/i18n/fill";
import { formatAmount } from "@/lib/format-money";

type Body = { error?: unknown; code?: unknown; min_order_amount?: unknown } | null | undefined;
type T = (key: TranslationKey) => string;

const COUPON_KEYS = {
  coupon_not_found: "Checkout.couponNotFound",
  coupon_expired: "Checkout.couponExpired",
  coupon_usage_limit: "Checkout.couponUsageLimit",
  coupon_min_order: "Checkout.couponMinOrder",
  coupon_unavailable: "Checkout.couponUnavailable",
} as const satisfies Record<string, TranslationKey>;

const MIN_ORDER_TEXT = /^Minimum order amount of ([\d.]+) AZN required$/;

/** The coupon case of an answer: the stable `code`, or (an older API sends none) its known English sentence. */
function couponCase(data: Body): { key: keyof typeof COUPON_KEYS; amount?: string } | null {
  if (typeof data?.code === "string" && data.code in COUPON_KEYS) {
    const amount = data.min_order_amount;
    return { key: data.code as keyof typeof COUPON_KEYS, amount: typeof amount === "number" ? String(amount) : undefined };
  }
  const text = typeof data?.error === "string" ? data.error : "";
  const min = MIN_ORDER_TEXT.exec(text);
  if (min) return { key: "coupon_min_order", amount: min[1] };
  if (text === "Invalid or expired coupon") return { key: "coupon_not_found" };
  if (text === "Coupon has expired") return { key: "coupon_expired" };
  if (text.startsWith("Coupon usage limit")) return { key: "coupon_usage_limit" };
  if (text === "Coupon is no longer available") return { key: "coupon_unavailable" };
  return null;
}

/** Translated text for a coupon answer; `fallback` when the case is not known. Never shows server text. */
export function couponErrorText(t: T, data: Body, fallback: TranslationKey): string {
  const c = couponCase(data);
  if (!c) return t(fallback);
  const text = t(COUPON_KEYS[c.key]);
  return fill(text, { amount: c.amount ? formatAmount(c.amount) : "" });
}

/** Translated text for a failed POST /orders answer that the checkout has no special case for. */
export function orderErrorText(t: T, data: Body): string {
  if (couponCase(data)) return couponErrorText(t, data, "StoreBuy.checkout.placeFailed");
  const text = typeof data?.error === "string" ? data.error : "";
  if (text === "Insufficient stock" || text === "Out of stock") return t("Checkout.outOfStock");
  // #287: the shop turned gift orders off meanwhile, a gift field is wrong, or pickup was picked for a gift.
  if (text === "recipient_order_unavailable") return t("StoreBuy.gift.errors.unavailable");
  if (text === "recipient_invalid") return t("StoreBuy.gift.errors.invalid");
  if (text === "recipient_needs_delivery") return t("StoreBuy.gift.errors.needsDelivery");
  if (text === "Product is unavailable for purchase" || text.startsWith("Product not found")) {
    return t("Checkout.productUnavailable");
  }
  return t("StoreBuy.checkout.placeFailed");
}
