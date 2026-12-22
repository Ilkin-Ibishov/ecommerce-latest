import { describe, it, expect } from "vitest";
import { formatPercent, isZeroLine, lineDiscountTooLarge, lineGross, parseLineDiscount } from "@/components/admin/counter/line-discount";

const candle = { quantity: 3, unit_price: 10 };

describe("parseLineDiscount", () => {
  it("takes a percent up to 100 and an amount up to the line, with a dot or a comma", () => {
    expect(parseLineDiscount("10", "percent", 30)).toBe(10);
    expect(parseLineDiscount(" 7,5 ", "percent", 30)).toBe(7.5);
    expect(parseLineDiscount("100", "percent", 30)).toBe(100);
    expect(parseLineDiscount("30.00", "amount", 30)).toBe(30);
    expect(parseLineDiscount("0.01", "amount", 30)).toBe(0.01);
  });

  it("refuses 0, more than the most, three decimals and text", () => {
    for (const bad of ["", "0", "0.00", "100.01", "-5", "7.255", "1e1", "abc"]) expect(parseLineDiscount(bad, "percent", 30)).toBeNull();
    for (const bad of ["0", "30.01", "-1"]) expect(parseLineDiscount(bad, "amount", 30)).toBeNull();
  });
});

describe("a line and its discount", () => {
  it("an AZN discount can be more than the line after the quantity goes down; a percent cannot", () => {
    const discount = { type: "amount", value: 25 } as const;
    expect(lineGross(candle)).toBe(30);
    expect(lineDiscountTooLarge({ ...candle, discount })).toBe(false);
    expect(lineDiscountTooLarge({ ...candle, quantity: 2, discount })).toBe(true);
    expect(lineDiscountTooLarge({ ...candle, quantity: 1, discount: { type: "percent", value: 100 } })).toBe(false);
  });

  it("is a 0.00 line after its own discount, but not while the discount is too large", () => {
    expect(isZeroLine({ quantity: 1, unit_price: 0 })).toBe(true);
    expect(isZeroLine(candle)).toBe(false);
    expect(isZeroLine({ ...candle, discount: { type: "percent", value: 100 } })).toBe(true);
    expect(isZeroLine({ ...candle, discount: { type: "amount", value: 30 } })).toBe(true);
    expect(isZeroLine({ ...candle, discount: { type: "amount", value: 31 } })).toBe(false);
    expect(isZeroLine({ quantity: 1, unit_price: 0.1, discount: { type: "percent", value: 1 } })).toBe(false);
  });

  it("prints a percent without needless zeros", () => {
    expect([10, 7.5, "12.50", 0.25].map(formatPercent)).toEqual(["10%", "7.5%", "12.5%", "0.25%"]);
  });
});
