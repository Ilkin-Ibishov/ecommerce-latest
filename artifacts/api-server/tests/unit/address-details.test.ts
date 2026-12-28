import { describe, it, expect } from "vitest";
import { addressArg, addressDetailsOf } from "../../src/lib/address-details";

// #500 (docs/archive/design-notes/delivery-v2-phase-2.md §3.4): the address details sent to and read from an order.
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

describe("addressArg with the address book (#501)", () => {
  it("passes a picked saved address and ignores save", () => {
    expect(addressArg({ floor: "2" }, { customerAddressId: "a1", save: true, label: "Ev", city: "Bakı" }))
      .toEqual({ floor: "2", customer_address_id: "a1" });
  });
  it("asks to save a typed address with its label and city", () => {
    expect(addressArg(null, { save: true, label: " Ev ", city: "Bakı" })).toEqual({ save: true, label: "Ev", city: "Bakı" });
  });
  it("passes nothing when the customer neither picked nor saved", () => {
    expect(addressArg(null, { save: false, label: "Ev" })).toBeUndefined();
  });
});

describe("addressArg with the map pin (#502)", () => {
  it("passes the point, the source and a trimmed place id", () => {
    expect(addressArg(null, null, { lat: 40.4093, lng: 49.8671, source: "autocomplete", place_id: " ChIJ " }))
      .toEqual({ lat: 40.4093, lng: 49.8671, address_source: "autocomplete", place_id: "ChIJ" });
  });
  it("sends a pin together with details and a saved address", () => {
    expect(addressArg({ floor: "2" }, { customerAddressId: "a1" }, { lat: 40.4, lng: 49.8, source: "pin" }))
      .toEqual({ floor: "2", customer_address_id: "a1", lat: 40.4, lng: 49.8, address_source: "pin" });
  });
});
