// @vitest-environment jsdom
// #500 (docs/archive/design-notes/delivery-v2-phase-2.md §3.4): address details on checkout, the phone-order form and the
// courier card.
import { describe, it, expect, vi, afterEach } from "vitest";
import React from "react";
import { render, fireEvent, screen, cleanup } from "@testing-library/react";
import { AddressDetailsFields } from "@/components/delivery/AddressDetailsFields";
import { addressDetailsBody, formatAddressDetails, EMPTY_ADDRESS_DETAILS } from "@/lib/address-details";
import { CourierDeliveryCard, type CourierOrder } from "@/pages/admin/courier/CourierDeliveryCard";

const h = React.createElement;
const t = (k: string) => k;

vi.mock("@/lib/i18n/context");
afterEach(cleanup);

describe("addressDetailsBody", () => {
  it("sends only the filled details, trimmed", () => {
    expect(addressDetailsBody({ ...EMPTY_ADDRESS_DETAILS, building: " 12A ", floor: "  ", landmark: "Metro" }))
      .toEqual({ building: "12A", landmark: "Metro" });
  });
  it("sends nothing when no detail is filled", () => {
    expect(addressDetailsBody(EMPTY_ADDRESS_DETAILS)).toBeUndefined();
  });
});

describe("formatAddressDetails", () => {
  it("shows only the filled parts, in a fixed order", () => {
    expect(formatAddressDetails({ apartment: "41", building: "12A", landmark: "Metro", floor: null }, t))
      .toBe("Delivery.detailBuilding 12A · Delivery.detailApartment 41 · Delivery.detailLandmark: Metro");
  });
  it("is empty for an old order without details", () => {
    expect(formatAddressDetails({ building: null, entrance: null }, t)).toBe("");
    expect(formatAddressDetails(null, t)).toBe("");
  });
});

describe("AddressDetailsFields", () => {
  it("starts folded and reports each typed value", () => {
    const onChange = vi.fn();
    const { container } = render(h(AddressDetailsFields, { idPrefix: "t", value: EMPTY_ADDRESS_DETAILS, onChange }));
    expect(container.querySelector("details")?.hasAttribute("open")).toBe(false);
    fireEvent.change(screen.getByLabelText("Delivery.detailFloor"), { target: { value: "5" } });
    expect(onChange).toHaveBeenCalledWith({ ...EMPTY_ADDRESS_DETAILS, floor: "5" });
  });
  it("opens by itself when a value is already filled, and caps each field at 100 characters", () => {
    const { container } = render(h(AddressDetailsFields, { idPrefix: "t", value: { ...EMPTY_ADDRESS_DETAILS, entrance: "2" }, onChange: () => {} }));
    expect(container.querySelector("details")?.hasAttribute("open")).toBe(true);
    expect(screen.getByLabelText("Delivery.detailLandmark").getAttribute("maxlength")).toBe("100");
  });
});

describe("AddressDetailsFields stays open", () => {
  it("does not fold shut when the last filled detail is cleared", () => {
    const Harness = () => {
      const [value, setValue] = React.useState({ ...EMPTY_ADDRESS_DETAILS, floor: "5" });
      return h(AddressDetailsFields, { idPrefix: "t", value, onChange: setValue });
    };
    const { container } = render(h(Harness));
    fireEvent.change(screen.getByLabelText("Delivery.detailFloor"), { target: { value: "" } });
    expect(container.querySelector("details")?.hasAttribute("open")).toBe(true);
  });
});

describe("CourierDeliveryCard address details", () => {
  const order: CourierOrder = {
    id: "abcdef12-0000-4000-8000-000000000000", status: "shipped", customer_name: "Aysel", customer_phone: "+994501112233",
    delivery_address: "Nizami 1", city: "Bakı", delivery_method_name: "Kuryer", notes: null, courier_note: null,
    total: 45, to_collect: 40, items: [],
  };
  it("shows the details under the address", () => {
    render(h(CourierDeliveryCard, { order: { ...order, address_details: { entrance: "2", floor: "5" } }, statusLabel: (s: string) => s, act: vi.fn() }));
    expect(screen.getByText("Delivery.detailEntrance 2 · Delivery.detailFloor 5")).toBeTruthy();
  });
  it("shows nothing extra for an order without details", () => {
    const { container } = render(h(CourierDeliveryCard, { order, statusLabel: (s: string) => s, act: vi.fn() }));
    expect(container.textContent).not.toContain("Delivery.detail");
  });
});
