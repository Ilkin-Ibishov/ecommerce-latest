import { describe, expect, it } from "vitest";
import { isOrderPhoneOk } from "./order-phone";

describe("isOrderPhoneOk", () => {
  it("takes a whole number in the usual ways it is typed", () => {
    for (const p of ["+994501234567", "0501234567", "50 123 45 67", "+905321234567", "+90 (532) 123-45-67", " +994 (50) 123-45-67 "]) expect(isOrderPhoneOk(p)).toBe(true);
  });
  it("refuses a short or empty one", () => {
    for (const p of ["12", "+9053", "+1234567890123456", "", "+99450123", "abc"]) expect(isOrderPhoneOk(p)).toBe(false);
  });
});
