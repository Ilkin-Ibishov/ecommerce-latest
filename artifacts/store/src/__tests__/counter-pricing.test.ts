import { describe, it, expect } from "vitest";
import fc from "fast-check";
import { allocate, lineDiscountQ, priceCounterSale, type BundleDefinition, type LineDiscount, type PricingLine } from "@workspace/counter-pricing";

const line = (line_no: number, variant_id: string, quantity: number, price: number, bundle_id?: string): PricingLine =>
  ({ line_no, variant_id, quantity, charged_unit_price: price, bundle_id });
const q = (azn: number) => Math.round(azn * 100);

const box: BundleDefinition = {
  id: "box", bundle_price: 25, lines: [{ variant_id: "A", quantity: 1 }, { variant_id: "B", quantity: 1 }],
};

describe("counter pricing", () => {
  it("no discount: total is the sum of lines", () => {
    const r = priceCounterSale([line(1, "A", 2, 10), line(2, "B", 1, 5.5)], [], 0);
    expect(r.total_amount).toBe(25.5);
    expect(r.lines.map((l) => l.net_line_total)).toEqual([20, 5.5]);
  });

  it("one complete box gets the bundle price", () => {
    const r = priceCounterSale([line(1, "A", 1, 20, "box"), line(2, "B", 1, 10, "box")], [box], 0);
    expect(r.bundle_discount).toBe(5);
    expect(r.total_amount).toBe(25);
  });

  it("two boxes get the discount twice", () => {
    const r = priceCounterSale([line(1, "A", 2, 20, "box"), line(2, "B", 2, 10, "box")], [box], 0);
    expect(r.bundle_discount).toBe(10);
    expect(r.total_amount).toBe(50);
  });

  it("an incomplete box gets no discount", () => {
    const r = priceCounterSale([line(1, "A", 1, 20, "box")], [box], 0);
    expect(r.bundle_discount).toBe(0);
    expect(r.total_amount).toBe(20);
  });

  it("a bundle with no price is a shortcut only", () => {
    const r = priceCounterSale([line(1, "A", 1, 20, "box"), line(2, "B", 1, 10, "box")], [{ ...box, bundle_price: null }], 0);
    expect(r.total_amount).toBe(30);
  });

  it("owner discount after a bundle never makes a line negative", () => {
    const deep: BundleDefinition = { ...box, bundle_price: 1 };
    const r = priceCounterSale([line(1, "A", 1, 10, "box"), line(2, "B", 1, 0.5, "box"), line(3, "C", 1, 10)], [deep], 100);
    expect(r.lines.every((l) => l.net_line_total >= 0)).toBe(true);
    expect(r.total_amount).toBe(0);
  });

  it("free lines and a zero total do not divide by zero", () => {
    const r = priceCounterSale([line(1, "A", 1, 0), line(2, "B", 2, 0)], [], 5);
    expect(r.total_amount).toBe(0);
    expect(r.owner_discount).toBe(0);
  });

  it("rejects a tagged line whose variant is not in the bundle", () => {
    expect(() => priceCounterSale([line(1, "Z", 1, 5, "box")], [box], 0)).toThrow(/not in bundle/);
  });

  it("allocate hands out every qəpik and never exceeds a base", () => {
    fc.assert(fc.property(
      fc.array(fc.integer({ min: 0, max: 100_000 }), { minLength: 1, maxLength: 20 }),
      fc.integer({ min: 0, max: 2_000_000 }),
      (bases, amount) => {
        const sum = bases.reduce((a, b) => a + b, 0);
        const d = Math.min(amount, sum);
        const shares = allocate(d, bases);
        expect(shares.reduce((a, b) => a + b, 0)).toBe(sum > 0 ? d : 0);
        shares.forEach((s, i) => expect(s).toBeLessThanOrEqual(bases[i]));
      },
    ));
  });

  it("any cart: lines sum exactly to the total and none is negative", () => {
    fc.assert(fc.property(
      fc.array(fc.record({ qty: fc.integer({ min: 1, max: 5 }), price: fc.integer({ min: 0, max: 50_000 }) }), { minLength: 1, maxLength: 15 }),
      fc.integer({ min: 0, max: 100_000 }),
      (cart, ownerQ) => {
        const lines = cart.map((c, i) => line(i + 1, `V${i}`, c.qty, c.price / 100));
        const r = priceCounterSale(lines, [], ownerQ / 100);
        const sumQ = r.lines.reduce((s, l) => s + q(l.net_line_total), 0);
        expect(sumQ).toBe(q(r.total_amount));
        r.lines.forEach((l) => expect(l.net_line_total).toBeGreaterThanOrEqual(0));
      },
    ));
  });

  describe("a line's own discount", () => {
    const off = (l: PricingLine, type: LineDiscount["type"], value: number): PricingLine => ({ ...l, discount: { type, value } });

    it("comes before the sale discount, which is spread over what is left", () => {
      const r = priceCounterSale([line(1, "vase", 1, 100), off(line(2, "candle", 3, 10), "percent", 10)], [], 7);
      expect(r.lines.map((l) => l.line_discount)).toEqual([0, 3]);
      expect(r.lines.map((l) => l.net_line_total)).toEqual([94.49, 25.51]);
      expect(r).toMatchObject({ owner_discount: 7, total_amount: 120 });
    });

    it("rounds a percent half up, once for the whole line", () => {
      const net = (qty: number, price: number, percent: number) =>
        priceCounterSale([off(line(1, "A", qty, price), "percent", percent)], [], 0).lines[0];
      expect(net(3, 3.33, 12.5)).toMatchObject({ line_discount: 1.25, net_line_total: 8.74 });
      expect(net(1, 0.9, 5)).toMatchObject({ line_discount: 0.05, net_line_total: 0.85 });
      expect(net(1, 0.1, 1)).toMatchObject({ line_discount: 0, net_line_total: 0.1 });
      expect(net(4, 10, 10)).toMatchObject({ line_discount: 4, net_line_total: 36 });
    });

    it("takes AZN off the line once, and never more than the line", () => {
      expect(priceCounterSale([off(line(1, "A", 3, 10), "amount", 10)], [], 0).total_amount).toBe(20);
      expect(lineDiscountQ(2000, { type: "amount", value: 25 })).toBe(2000);
      expect(lineDiscountQ(2000, null)).toBe(0);
    });

    it("a gift box still takes no share of the sale discount beside a discounted line", () => {
      const giftBox = { ...line(1, "box", 1, 65), no_sale_discount: true };
      const r = priceCounterSale([giftBox, off(line(2, "candle", 3, 10), "amount", 5)], [], 5);
      expect(r.lines.map((l) => l.net_line_total)).toEqual([65, 20]);
    });

    it("any cart: prices less every discount are the total, and no line is negative", () => {
      const discount = fc.option(fc.oneof(
        fc.record({ type: fc.constant("percent" as const), value: fc.integer({ min: 1, max: 10_000 }).map((n) => n / 100) }),
        fc.record({ type: fc.constant("amount" as const), value: fc.integer({ min: 1, max: 300_000 }).map((n) => n / 100) }),
      ));
      fc.assert(fc.property(
        fc.array(fc.record({ qty: fc.integer({ min: 1, max: 9 }), price: fc.integer({ min: 0, max: 50_000 }), discount }), { minLength: 1, maxLength: 15 }),
        fc.integer({ min: 0, max: 100_000 }),
        (cart, ownerQ) => {
          const lines = cart.map((c, i) => ({ ...line(i + 1, `V${i}`, c.qty, c.price / 100), discount: c.discount }));
          const r = priceCounterSale(lines, [], ownerQ / 100);
          const gross = cart.reduce((s, c) => s + c.qty * c.price, 0);
          const own = r.lines.reduce((s, l) => s + q(l.line_discount), 0);
          expect(gross - own - q(r.owner_discount)).toBe(q(r.total_amount));
          expect(r.lines.reduce((s, l) => s + q(l.net_line_total), 0)).toBe(q(r.total_amount));
          r.lines.forEach((l) => expect(l.net_line_total).toBeGreaterThanOrEqual(0));
        },
      ));
    });

    // #812 PRC-01, the till side of the data rule MON-02: post_counter_sale refuses a sale whose sums disagree (ST023).
    // No old bundles here: the API refuses them since #341 (gift boxes replaced them); old bundles are covered below (#813).
    it("any cart with gift boxes: the sums post_counter_sale checks hold, and a box keeps its price after the sale discount", () => {
      const discount = fc.option(fc.oneof(
        fc.record({ type: fc.constant("percent" as const), value: fc.integer({ min: 1, max: 10_000 }).map((n) => n / 100) }),
        fc.record({ type: fc.constant("amount" as const), value: fc.integer({ min: 1, max: 300_000 }).map((n) => n / 100) }),
      ));
      fc.assert(fc.property(
        fc.array(fc.record({ qty: fc.integer({ min: 1, max: 9 }), price: fc.integer({ min: 0, max: 50_000 }), discount, box: fc.boolean() }),
          { minLength: 1, maxLength: 15 }),
        fc.integer({ min: 0, max: 300_000 }),
        (cart, ownerQ) => {
          // A box line takes no line discount: the server refuses one (ST097).
          const lines = cart.map((c, i) => ({ ...line(i + 1, `V${i}`, c.qty, c.price / 100), discount: c.box ? null : c.discount, no_sale_discount: c.box }));
          const r = priceCounterSale(lines, [], ownerQ / 100);
          const own = lines.map((l, i) => lineDiscountQ(cart[i].qty * cart[i].price, l.discount));
          r.lines.forEach((l, i) => expect(q(l.line_discount)).toBe(own[i]));
          const afterOwn = cart.map((c, i) => c.qty * c.price - own[i]);
          expect(afterOwn.reduce((s, n) => s + n, 0) - q(r.owner_discount)).toBe(q(r.total_amount));
          expect(r.lines.reduce((s, l) => s + q(l.net_line_total), 0)).toBe(q(r.total_amount));
          expect(q(r.owner_discount)).toBeLessThanOrEqual(Math.min(ownerQ, afterOwn.reduce((s, n, i) => s + (cart[i].box ? 0 : n), 0)));
          r.lines.forEach((l, i) => {
            expect(q(l.net_line_total)).toBeGreaterThanOrEqual(0);
            expect(q(l.net_line_total)).toBeLessThanOrEqual(afterOwn[i]);
            if (cart[i].box) expect(q(l.net_line_total)).toBe(afterOwn[i]);
          });
        },
      ));
    });

    it("gh-813: bundle discount after a line discount allocates over what is left and never makes a line negative", () => {
      const b: BundleDefinition = {
        id: "b",
        bundle_price: 5,
        lines: [{ variant_id: "A", quantity: 1 }, { variant_id: "C", quantity: 1 }],
      };
      const r = priceCounterSale(
        [off(line(1, "A", 1, 10, "b"), "percent", 90), line(2, "C", 1, 10, "b")],
        [b],
        0,
      );
      expect(r.lines.map((l) => l.line_discount)).toEqual([9, 0]);
      expect(r.lines.map((l) => l.net_line_total)).toEqual([0, 0]);
      expect(r.bundle_discount).toBe(11);
      expect(r.owner_discount).toBe(0);
      expect(r.total_amount).toBe(0);
    });

    it("gh-813: any cart with old bundles and line discounts keeps sums exact and lines non-negative", () => {
      const discount = fc.option(fc.oneof(
        fc.record({ type: fc.constant("percent" as const), value: fc.integer({ min: 1, max: 10_000 }).map((n) => n / 100) }),
        fc.record({ type: fc.constant("amount" as const), value: fc.integer({ min: 1, max: 300_000 }).map((n) => n / 100) }),
      ));
      fc.assert(fc.property(
        fc.integer({ min: 1, max: 5 }),
        fc.integer({ min: 1, max: 5 }),
        fc.integer({ min: 0, max: 50_000 }),
        fc.integer({ min: 0, max: 50_000 }),
        fc.integer({ min: 0, max: 50_000 }),
        discount,
        discount,
        fc.integer({ min: 0, max: 100_000 }),
        (qtyA, qtyB, priceA, priceB, bundlePrice, dA, dB, ownerQ) => {
          const b: BundleDefinition = {
            id: "b",
            bundle_price: bundlePrice / 100,
            lines: [{ variant_id: "A", quantity: 1 }, { variant_id: "B", quantity: 1 }],
          };
          const lines: PricingLine[] = [
            { ...line(1, "A", qtyA, priceA / 100, "b"), discount: dA },
            { ...line(2, "B", qtyB, priceB / 100, "b"), discount: dB },
          ];
          const r = priceCounterSale(lines, [b], ownerQ / 100);
          const gross = [qtyA * priceA, qtyB * priceB];
          const own = lines.map((l, i) => lineDiscountQ(gross[i], l.discount));
          const afterOwn = gross.map((g, i) => g - own[i]);
          expect(afterOwn.reduce((s, n) => s + n, 0) - q(r.bundle_discount) - q(r.owner_discount)).toBe(q(r.total_amount));
          expect(r.lines.reduce((s, l) => s + q(l.net_line_total), 0)).toBe(q(r.total_amount));
          expect(q(r.bundle_discount)).toBeGreaterThanOrEqual(0);
          expect(q(r.owner_discount)).toBeGreaterThanOrEqual(0);
          r.lines.forEach((l, i) => {
            expect(q(l.net_line_total)).toBeGreaterThanOrEqual(0);
            expect(q(l.net_line_total)).toBeLessThanOrEqual(afterOwn[i]);
          });
        },
      ));
    });
  });
});
