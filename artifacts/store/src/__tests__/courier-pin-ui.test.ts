// @vitest-environment jsdom
// #503 (spec 9.2, FR-19, BR-19): the courier's card opens the customer's pin and gives directions.
import { describe, it, expect, vi, afterEach } from "vitest";
import React from "react";
import { render, fireEvent, screen, cleanup } from "@testing-library/react";

vi.mock("@/lib/i18n/context");

import { CourierDeliveryCard, type CourierOrder } from "@/pages/admin/courier/CourierDeliveryCard";

const h = React.createElement;
afterEach(cleanup);

const order: CourierOrder = {
  id: "abcdef12-0000-4000-8000-000000000000", status: "shipped", customer_name: "Aysel", customer_phone: "+994501112233",
  delivery_address: "Nizami 1", city: "Bakı", delivery_method_name: "Kuryer", notes: null, courier_note: null,
  total: 45, to_collect: 40, items: [],
};

describe("Courier card with the customer's pin", () => {
  it("opens every map app on the pin and gives directions to it", () => {
    render(h(CourierDeliveryCard, { order: { ...order, location: { lat: 40.4093, lng: 49.8671 } }, statusLabel: (s: string) => s, act: vi.fn() }));
    expect(screen.getByRole("link", { name: /^Admin\.Delivery\.directions/ }).getAttribute("href"))
      .toBe("https://www.google.com/maps/dir/?api=1&destination=40.4093,49.8671&travelmode=driving");
    fireEvent.click(screen.getByRole("button", { name: /^Admin\.Delivery\.openInMaps/ }));
    expect(screen.getByRole("link", { name: "Waze" }).getAttribute("href")).toBe("https://waze.com/ul?ll=40.4093,49.8671&navigate=yes");
    expect(screen.getByRole("link", { name: "Google Maps" }).getAttribute("href"))
      .toBe("https://www.google.com/maps/search/?api=1&query=40.4093,49.8671");
  });

  it("gives directions to the text address without a pin", () => {
    render(h(CourierDeliveryCard, { order, statusLabel: (s: string) => s, act: vi.fn() }));
    expect(screen.getByRole("link", { name: /^Admin\.Delivery\.directions/ }).getAttribute("href"))
      .toBe(`https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent("Bakı, Nizami 1")}&travelmode=driving`);
  });
});
