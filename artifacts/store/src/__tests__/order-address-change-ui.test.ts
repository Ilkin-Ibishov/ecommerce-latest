// @vitest-environment jsdom
// #504 (spec 12.2 FR-21, FR-22): changing the address after ordering, and the courier's pin fix.
import { describe, it, expect, vi, afterEach } from "vitest";
import React from "react";
import { render, fireEvent, screen, cleanup, waitFor } from "@testing-library/react";

const m = vi.hoisted(() => ({ fetch: vi.fn(), history: [] as unknown[] }));
vi.mock("@/lib/i18n/context");
vi.mock("@/lib/api", () => ({ apiUrl: (p: string) => `/api${p}` }));
vi.mock("@/lib/admin-fetch", () => ({ adminFetch: (url: string, init?: RequestInit) => m.fetch(url, init) }));
vi.mock("@/lib/supabase/client", () => ({
  createClient: () => {
    const chain: Record<string, unknown> = {
      select: () => chain, eq: () => chain,
      order: async () => ({ data: m.history, error: null }),
    };
    return { from: () => chain };
  },
}));

import { OrderAddressPanel } from "@/pages/admin/order-detail/OrderAddressPanel";
import { CourierDeliveryCard, type CourierOrder } from "@/pages/admin/courier/CourierDeliveryCard";

const h = React.createElement;
afterEach(() => { cleanup(); m.fetch.mockReset(); m.history = []; vi.restoreAllMocks(); });

const order = { id: "o1", status: "phone_verified", is_pickup: false, delivery_address: "Nizami 3", floor: "2", delivery_lat: null, delivery_lng: null };

describe("OrderAddressPanel", () => {
  it("shows the current address, its details and a map link before any change (#627)", () => {
    render(h(OrderAddressPanel, { order: { ...order, delivery_lat: 40.4, delivery_lng: 49.84 }, canChangeAddress: false, changesAfterDispatch: false, onSaved: () => {} }));
    expect(screen.getByText("Nizami 3")).toBeTruthy();
    expect(screen.getByText(/Delivery.detailFloor 2/)).toBeTruthy();
    expect(screen.getByText("Admin.OrderDetail.openInGoogleMaps")).toBeTruthy();
    expect(screen.getByText(/Admin.OrderDetail.pinnedOnMap/)).toBeTruthy();
  });

  it("sends the new address and closes after saving", async () => {
    m.fetch.mockResolvedValue({ ok: true, json: async () => ({ changed: true, notify_courier: false }) });
    const onSaved = vi.fn();
    render(h(OrderAddressPanel, { order, canChangeAddress: true, changesAfterDispatch: false, onSaved }));
    fireEvent.click(screen.getByText("Admin.OrderDesk.addressChange"));
    fireEvent.change(screen.getByDisplayValue("Nizami 3"), { target: { value: "Xətai 10" } });
    fireEvent.click(screen.getByText("Admin.OrderDesk.addressSave"));
    await waitFor(() => expect(onSaved).toHaveBeenCalled());
    const [url, init] = m.fetch.mock.calls[0]!;
    expect(url).toBe("/api/admin/orders/o1/address");
    // A new text is a new place: the old floor is not sent with it.
    expect(JSON.parse(String((init as RequestInit).body))).toEqual({ address: { delivery_address: "Xətai 10" } });
  });

  it("tells a seller that a shipped order is the owner's to change, and asks the owner for a reason", () => {
    render(h(OrderAddressPanel, { order: { ...order, status: "shipped" }, canChangeAddress: true, changesAfterDispatch: false, onSaved: () => {} }));
    expect(screen.getByText("Admin.OrderDesk.addressOwnerOnly")).toBeTruthy();
    expect(screen.queryByText("Admin.OrderDesk.addressChange")).toBeNull();
    cleanup();
    render(h(OrderAddressPanel, { order: { ...order, status: "shipped" }, canChangeAddress: true, changesAfterDispatch: true, onSaved: () => {} }));
    fireEvent.click(screen.getByText("Admin.OrderDesk.addressChange"));
    expect(screen.getByText("Admin.OrderDesk.addressReason")).toBeTruthy();
    expect((screen.getByText("Admin.OrderDesk.addressSave").closest("button") as HTMLButtonElement).disabled).toBe(true);
  });

  it("lists the history, the courier's pin fix included", async () => {
    m.history = [
      { id: "h2", kind: "courier", reason: null, old_value: {}, new_value: {}, changed_at: "2026-12-20T10:00:00Z" },
      { id: "h1", kind: "owner", reason: "Zəng", old_value: { delivery_address: "A" }, new_value: { delivery_address: "B" }, changed_at: "2026-12-20T09:00:00Z" },
    ];
    render(h(OrderAddressPanel, { order, canChangeAddress: true, changesAfterDispatch: true, onSaved: () => {} }));
    expect(await screen.findByText("Admin.OrderDesk.addressCourierPin")).toBeTruthy();
    expect(screen.getByText("Zəng")).toBeTruthy();
    expect(screen.getByText(/Admin\.OrderDesk\.addressByOwner/)).toBeTruthy();
  });
});

describe("Courier card pin fix", () => {
  const courierOrder: CourierOrder = {
    id: "abcdef12-0000-4000-8000-000000000000", status: "shipped", customer_name: "Aysel", customer_phone: null,
    delivery_address: "Nizami 1", city: "Bakı", delivery_method_name: "Kuryer", notes: null, courier_note: null,
    total: 45, to_collect: 40, items: [], address_changed_at: "2026-12-20T10:00:00Z",
  };
  it("saves where the courier stands after they confirm, and shows a changed address", async () => {
    Object.defineProperty(navigator, "geolocation", { configurable: true, value: {
      getCurrentPosition: (ok: (p: { coords: { latitude: number; longitude: number } }) => void) => ok({ coords: { latitude: 40.41, longitude: 49.86 } }),
    } });
    vi.spyOn(window, "confirm").mockReturnValue(true);
    const act = vi.fn().mockResolvedValue(null);
    render(h(CourierDeliveryCard, { order: courierOrder, statusLabel: (s: string) => s, act }));
    expect(screen.getByText("Admin.Delivery.addressChanged")).toBeTruthy();
    fireEvent.click(screen.getByText("Admin.Delivery.pinWrong"));
    await waitFor(() => expect(act).toHaveBeenCalledWith(courierOrder.id, "pin", { method: "POST", body: JSON.stringify({ lat: 40.41, lng: 49.86 }) }));
  });
});

describe("OrderAddressPanel changes", () => {
  it("sends only a changed detail, and nothing when nothing changed", async () => {
    m.fetch.mockResolvedValue({ ok: true, json: async () => ({ changed: true, notify_courier: false }) });
    render(h(OrderAddressPanel, { order, canChangeAddress: true, changesAfterDispatch: false, onSaved: () => {} }));
    fireEvent.click(screen.getByText("Admin.OrderDesk.addressChange"));
    expect((screen.getByText("Admin.OrderDesk.addressSave").closest("button") as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(screen.getByLabelText("Delivery.detailFloor"), { target: { value: "5" } });
    fireEvent.click(screen.getByText("Admin.OrderDesk.addressSave"));
    await waitFor(() => expect(m.fetch).toHaveBeenCalled());
    expect(JSON.parse(String((m.fetch.mock.calls[0]![1] as RequestInit).body))).toEqual({ address: { floor: "5" } });
  });
});

describe("Courier card gift (#287)", () => {
  const base: CourierOrder = {
    id: "abcdef12-0000-4000-8000-000000000001", status: "shipped", customer_name: "Kamran", customer_phone: "+994501112233",
    delivery_address: "Nizami 1", city: "Bakı", delivery_method_name: "Kuryer", notes: null, courier_note: null,
    total: 45, to_collect: 0, items: [],
  };
  it("names the recipient, who to call first and that it is a surprise, with a call link", () => {
    render(h(CourierDeliveryCard, { order: { ...base, gift: { recipient_name: "Leyla", recipient_phone: "+994 50 555 66 77", call_first: "sender", hide_prices: true, payer: "sender" } }, statusLabel: (s: string) => s, act: vi.fn() }));
    expect(screen.getByText(/Leyla/)).toBeTruthy();
    expect(screen.getByText("Admin.GiftOrders.courierFirstSender")).toBeTruthy();
    expect(screen.getByText("Admin.GiftOrders.courierSurprise")).toBeTruthy();
    expect(screen.getByText(/Admin.GiftOrders.courierCallRecipient/).closest("a")!.getAttribute("href")).toBe("tel:+994505556677");
  });
  it("shows nothing extra on an ordinary order", () => {
    render(h(CourierDeliveryCard, { order: base, statusLabel: (s: string) => s, act: vi.fn() }));
    expect(screen.queryByText("Admin.GiftOrders.badge", { exact: false })).toBeNull();
  });
});
