import { describe, it, expect } from "vitest";
import { addressArg, addressDetailsOf } from "../../src/lib/address-details";

// #500 (docs/design-notes/delivery-v2-phase-2.md §3.4): the address details sent to and read from an order.
describe("addressArg", () => {
  it("keeps only filled details, trimmed", () => {
    expect(addressArg({ building: " 12A ", entrance: "  ", floor: null, landmark: "Metro" }))
      .toEqual({ building: "12A", landmark: "Metro" });
  });
  it("is undefined when nothing is filled, so the database keeps the details null", () => {
    expect(addressArg(undefined)).toBeUndefined();
    expect(addressArg(null)).toBeUndefined();
    expect(addressArg({ building: "", apartment: null })).toBeUndefined();
  });
});

describe("addressDetailsOf", () => {
  it("returns all five keys when any is filled", () => {
    expect(addressDetailsOf({ floor: "3" }))
      .toEqual({ building: null, entrance: null, floor: "3", apartment: null, landmark: null });
  });
  it("is null for an order placed without details", () => {
    expect(addressDetailsOf({ building: null, entrance: null })).toBeNull();
  });
});
