import { describe, it, expect } from "vitest";
import { buildShippedMessage, paymentLine, type ShippedOrder } from "../../src/lib/shipped-message";
import { bakuMonthStarts } from "../../src/lib/whatsapp-usage";

const ORDER_ID = "2c83c2cb-e1d3-5dab-b192-ab3400bdfee8";
const base: ShippedOrder = {
  orderNumber: 1042,
  items: [{ title: "Hədiyyə qutusu", quantity: 2 }],
  deliveryFee: 5,
  totalAzn: 55,
  transferredAzn: 0,
  hasAccount: true,
};
const build = (order: Partial<ShippedOrder>, origin: string | null = "https://shop.example.az") =>
  buildShippedMessage({ storeName: "Golden", storePhone: "+994501112233", orderId: ORDER_ID, order: { ...base, ...order }, origin });

describe("#615 shipped message", () => {
  it("carries the final items, fee, total and the tracking link on the store's own domain", () => {
    const text = build({});
    expect(text).toContain("Sifariş #1042");
    expect(text).toContain("• Hədiyyə qutusu × 2");
    expect(text).toContain("🚚 Çatdırılma: 5.00 ₼");
    expect(text).toContain("💵 Yekun: 55.00 ₼ — çatdırılmada ödəniləcək");
    expect(text).toContain("Sifarişi izlə: https://shop.example.az/az/orders/2c83c2cb");
    expect(text).toContain("Sualınız üçün: +994501112233");
  });

  it("#715: names the order by its number; the link keeps the id, so links already sent keep working", () => {
    expect(build({}).split("\n")[0]).toBe("🚚 Golden — Sifariş #1042");
    expect(build({ orderNumber: null })).toContain("Sifariş #2C83C2CB");
  });

  it("says free delivery for a zero fee", () => {
    expect(build({ deliveryFee: 0 })).toContain("🚚 Çatdırılma: pulsuz");
  });

  it("leaves the link out without a domain or without a customer account (the page would not open)", () => {
    expect(build({}, null)).not.toContain("Sifarişi izlə");
    expect(build({ hasAccount: false })).not.toContain("Sifarişi izlə");
  });
});

describe("#615 payment line", () => {
  it("fully transferred", () => {
    expect(paymentLine(55, 55)).toBe("💵 Yekun: 55.00 ₼ — köçürmə ilə ödənilib");
  });
  it("partly transferred shows what is still due at the door", () => {
    expect(paymentLine(50, 20)).toBe("💵 Yekun: 50.00 ₼ — ödənilib: 20.00 ₼, çatdırılmada ödəniləcək: 30.00 ₼");
  });
  it("nothing transferred", () => {
    expect(paymentLine(50, 0)).toBe("💵 Yekun: 50.00 ₼ — çatdırılmada ödəniləcək");
  });
  it("does not read a rounding remainder as money due", () => {
    expect(paymentLine(10.1, 10.099999)).toBe("💵 Yekun: 10.10 ₼ — köçürmə ilə ödənilib");
  });
});

describe("#615 Part E: shop months (Asia/Baku)", () => {
  it("1 Jan 01:00 Baku is already January, though it is still 31 Dec in UTC", () => {
    const m = bakuMonthStarts(new Date("2026-12-31T21:00:00Z"));
    expect(m).toEqual({ thisMonth: "2026-12-31T20:00:00.000Z", lastMonth: "2026-11-30T20:00:00.000Z" });
  });
  it("mid-month", () => {
    expect(bakuMonthStarts(new Date("2026-12-23T15:00:00Z"))).toEqual({
      thisMonth: "2026-11-30T20:00:00.000Z",
      lastMonth: "2026-10-31T20:00:00.000Z",
    });
  });
});
