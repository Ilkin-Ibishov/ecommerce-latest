// @vitest-environment jsdom
// #503 (spec 9.2, FR-19, BR-19): the courier's card and the admin order page open the customer's pin.
import { describe, it, expect, vi, afterEach } from "vitest";
import React from "react";
import { render, fireEvent, screen, cleanup } from "@testing-library/react";

vi.mock("@/lib/i18n/context");

import { CourierDeliveryCard, type CourierOrder } from "@/pages/admin/courier/CourierDeliveryCard";
import { OrderSummaryCards } from "@/pages/admin/order-detail/OrderSummaryCards";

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

describe("Admin order page map link", () => {
  const row = {
    customer_name: "Aysel", customer_phone: "+994501112233", delivery_address: "Nizami 1", city: "Bakı", is_pickup: false,
    total_azn: 45, subtotal_azn: 40, delivery_fee_azn: 5, discount_azn: 0, created_at: "2026-12-19T10:00:00Z", order_items: [],
  };
  it("opens the pin when the order has one, and says it is pinned", () => {
    render(h(OrderSummaryCards, { order: { ...row, delivery_lat: 40.4093, delivery_lng: 49.8671 } }));
    expect(screen.getByRole("link", { name: "Admin.OrderDetail.openInGoogleMaps" }).getAttribute("href"))
      .toBe("https://www.google.com/maps/search/?api=1&query=40.4093,49.8671");
    expect(screen.getByText(/Admin\.OrderDetail\.pinnedOnMap/)).toBeTruthy();
  });
  it("searches the text address without a pin, and shows no link for pickup", () => {
    render(h(OrderSummaryCards, { order: { ...row, delivery_lat: null, delivery_lng: null } }));
    expect(screen.getByRole("link", { name: "Admin.OrderDetail.openInGoogleMaps" }).getAttribute("href"))
      .toBe(`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent("Bakı, Nizami 1")}`);
    expect(screen.queryByText(/Admin\.OrderDetail\.pinnedOnMap/)).toBeNull();
    cleanup();
    render(h(OrderSummaryCards, { order: { ...row, is_pickup: true } }));
    expect(screen.queryByRole("link", { name: "Admin.OrderDetail.openInGoogleMaps" })).toBeNull();
  });
});
