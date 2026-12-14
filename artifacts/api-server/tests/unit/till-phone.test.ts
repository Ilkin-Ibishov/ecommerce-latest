import { describe, expect, it } from "vitest";
import { normalisePhone, phoneDigits } from "../../src/lib/till-phone";

// S6 audit m7: the same Azerbaijani number typed in different ways is one till customer.
describe("normalisePhone", () => {
  it("gives one form for the usual ways a local number is typed", () => {
    for (const typed of ["+994 50 111-22-33", "050 111 22 33", "50 111 22 33", "994501112233", "00994 (50) 111.22.33"]) {
      expect(normalisePhone(typed)).toBe("+994501112233");
    }
  });
  it("keeps other numbers as typed, without separators", () => {
    expect(normalisePhone("+7 912 345-67-89")).toBe("+79123456789");
    expect(normalisePhone("12345")).toBe("12345");
  });
});

describe("phoneDigits", () => {
  it("matches a search typed locally against a stored number", () => {
    expect(phoneDigits("+994501112233").includes(phoneDigits("0501"))).toBe(true);
    expect(phoneDigits("+994501112233").includes(phoneDigits("111 22"))).toBe(true);
  });
});
