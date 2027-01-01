import { describe, it, expect } from "vitest";
import fc from "fast-check";
import { formatAmount, formatAzn, toAmount, MONEY_EMPTY } from "@/lib/format-money";

// Slice P, AC1: one money format, "12.50 AZN", that never prints NaN or "-0.00".
describe("formatAzn", () => {
  it.each([
    [12.5, "12.50 AZN"],
    [0, "0.00 AZN"],
    [-3, "-3.00 AZN"],
    ["19.9", "19.90 AZN"],
    ["  7 ", "7.00 AZN"],
    [1.005, "1.01 AZN"],
    [2.675, "2.68 AZN"],
    [-1.005, "-1.01 AZN"],
    [-0.004, "0.00 AZN"],
    [-0, "0.00 AZN"],
    [1234567.891, "1\u00a0234\u00a0567.89 AZN"],
    [11357.5, "11\u00a0357.50 AZN"],
    [-1000, "-1\u00a0000.00 AZN"],
    [999.99, "999.99 AZN"],
    ["-2.5", "-2.50 AZN"],
    ["+4", "4.00 AZN"],
    [".5", "0.50 AZN"],
  ])("formats %p as %p", (input, expected) => {
    expect(formatAzn(input)).toBe(expected);
  });

  it.each([null, undefined, "", "   ", "abc", Number.NaN, Number.POSITIVE_INFINITY, "1,50", "0x10", "0b11", "1e3", "1.2.3", "-"])(
    "shows the empty marker for %p",
    (input) => {
      expect(formatAzn(input as never)).toBe(MONEY_EMPTY);
      expect(toAmount(input as never)).toBeNull();
    },
  );

  it("always has two decimals, the AZN code and no negative zero (property)", () => {
    fc.assert(
      fc.property(fc.double({ min: -1e9, max: 1e9, noNaN: true }), (n) => {
        const out = formatAzn(n);
        expect(out).toMatch(/^-?\d{1,3}(\u00a0\d{3})*\.\d{2} AZN$/);
        expect(out.startsWith("-0.00")).toBe(false);
        // Within half a qəpik of the input.
        expect(Math.abs(Number(out.replace(" AZN", "").replaceAll("\u00a0", "")) - n)).toBeLessThanOrEqual(0.005 + 1e-6);
      }),
    );
  });

  it("gives the same text for a number and its string form (property)", () => {
    fc.assert(
      fc.property(fc.integer({ min: -10_000_000, max: 10_000_000 }), (cents) => {
        const n = cents / 100;
        expect(formatAzn(String(n))).toBe(formatAzn(n));
        expect(formatAzn(n).replaceAll("\u00a0", "")).toBe(`${n < 0 ? "-" : ""}${(Math.abs(cents) / 100).toFixed(2)} AZN`);
      }),
    );
  });
});

describe("formatAmount", () => {
  it("formats amounts >= 1000 with no-break space thousands grouping without currency suffix", () => {
    expect(formatAmount(1020)).toBe("1\u00a0020.00");
    expect(formatAmount(11357.5)).toBe("11\u00a0357.50");
    expect(formatAmount(999.99)).toBe("999.99");
    expect(formatAmount(null)).toBe(MONEY_EMPTY);
  });
});
