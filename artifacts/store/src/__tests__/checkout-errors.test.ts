import { describe, it, expect } from "vitest";
import { couponErrorText, orderErrorText } from "@/lib/checkout-errors";
import { isCouponExpired } from "@/pages/admin/CouponsPage";

const t = (key: string) => key;

describe("coupon and order error texts", () => {
  it("maps a stable code, with the minimum amount", () => {
    expect(couponErrorText(t, { error: "x", code: "coupon_expired" }, "Checkout.invalidCoupon")).toBe("Checkout.couponExpired");
    expect(couponErrorText(t, { error: "x", code: "coupon_min_order", min_order_amount: 50 }, "Checkout.invalidCoupon")).toBe("Checkout.couponMinOrder");
  });

  it("still understands an older API that sends no code", () => {
    expect(couponErrorText(t, { error: "Coupon has expired" }, "Checkout.invalidCoupon")).toBe("Checkout.couponExpired");
    expect(couponErrorText(t, { error: "Invalid or expired coupon" }, "Checkout.invalidCoupon")).toBe("Checkout.couponNotFound");
    expect(couponErrorText(t, { error: "Coupon usage limit reached" }, "Checkout.invalidCoupon")).toBe("Checkout.couponUsageLimit");
  });

  it("falls back to translated text and never shows server text", () => {
    expect(couponErrorText(t, { error: "[{\"code\":\"invalid_type\"}]" }, "Checkout.invalidCoupon")).toBe("Checkout.invalidCoupon");
    expect(orderErrorText(t, { error: "[{\"code\":\"invalid_type\"}]" })).toBe("StoreBuy.checkout.placeFailed");
    expect(orderErrorText(t, undefined)).toBe("StoreBuy.checkout.placeFailed");
  });

  it("maps stock and product answers of POST /orders", () => {
    // The API's answer also names the product; the mapper reads only `error`.
    const stockAnswer = { error: "Insufficient stock", product_id: "p" };
    expect(orderErrorText(t, stockAnswer)).toBe("Checkout.outOfStock");
    expect(orderErrorText(t, { error: "Out of stock" })).toBe("Checkout.outOfStock");
    expect(orderErrorText(t, { error: "Product is unavailable for purchase" })).toBe("Checkout.productUnavailable");
    expect(orderErrorText(t, { error: "Coupon is no longer available" })).toBe("Checkout.couponUnavailable");
  });

  it("fills the minimum amount into the text", () => {
    const real = (k: string) => (k === "Checkout.couponMinOrder" ? "min {amount} AZN" : k);
    expect(couponErrorText(real, { error: "Minimum order amount of 30 AZN required" }, "Checkout.invalidCoupon")).toBe("min 30.00 AZN");
  });
});

describe("isCouponExpired", () => {
  it("counts a date-only expiry to the end of that Baku day", () => {
    expect(isCouponExpired(null)).toBe(false);
    expect(isCouponExpired("2000-01-01")).toBe(true);
    expect(isCouponExpired("2999-01-01")).toBe(false);
    expect(isCouponExpired("2000-01-01T10:00:00Z")).toBe(true);
  });
});
