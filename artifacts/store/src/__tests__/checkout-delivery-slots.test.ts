// @vitest-environment jsdom
// #617: a day with hours lists them after the day; a full one cannot be chosen and the hours are required.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import React from "react";
import { render, fireEvent, screen, cleanup, waitFor } from "@testing-library/react";

const cart = vi.hoisted(() => ({
  items: [{ product_id: "prod-1", slug: "p", title: "Vase", price: 50, image: null, quantity: 1 }],
  subtotal: 50, sessionId: "s", removeItem: vi.fn(), clearCart: vi.fn(), updateQty: vi.fn(), setPrice: vi.fn(),
}));
// One object each: the page re-reads the profile and the addresses whenever they change identity.
const fixed = vi.hoisted(() => ({
  profile: { profile: { full_name: "Aysel", phone: "+994501234567" }, updateProfile: vi.fn() },
  book: { addresses: [] },
}));
vi.mock("@/lib/i18n/context");
vi.mock("@/lib/api", () => ({ apiUrl: (p: string) => `/api${p}` }));
vi.mock("@/lib/cart/context", () => ({ useCart: () => cart }));
vi.mock("@/lib/settings/context", () => ({ useSettings: () => ({ settings: { delivery_fee_azn: null, free_delivery_threshold_azn: null, contact: {} }, refreshSettings: vi.fn() }) }));
vi.mock("@/lib/hooks/useProfile", () => ({ useProfile: () => fixed.profile }));
vi.mock("@/lib/hooks/useAddressBook", () => ({ useAddressBook: () => fixed.book }));
vi.mock("@/lib/supabase/client", () => ({
  createClient: () => ({ auth: {
    getUser: async () => ({ data: { user: { id: "u-1" } } }),
    getSession: async () => ({ data: { session: { access_token: "tok" } } }),
    onAuthStateChange: () => ({ data: { subscription: { unsubscribe: () => {} } } }),
  } }),
}));

import CheckoutPage from "@/pages/storefront/CheckoutPage";

const method = (id: string, over: Record<string, unknown> = {}) => ({
  id, name: id, price: 5, free_over: null, eta_min_days: 1, eta_max_days: 2, reach_all: false, is_pickup: false, cities: ["Bakı"],
  promised_from: "2026-12-23", promised_to: "2026-12-24", ...over,
});
const COURIER = method("kuryer");
const PICKUP = method("pickup", { price: 0, reach_all: true, is_pickup: true, cities: [], promised_from: null, promised_to: null });

let methods: unknown[];
type Slot = { id: string; start: string; end: string; full: boolean };
let days: { status: number; list: { date: string; slots: Slot[] | null }[] };
let order: { status: number; body: unknown };
const fetchMock = vi.fn(async (url: string, _init?: RequestInit) => {
  const path = String(url).replace(/^.*\/api/, "");
  const answer = (body: unknown, status = 200) => ({ ok: status < 400, status, json: async () => body, text: async () => JSON.stringify(body) });
  if (path === "/delivery-cities") return answer([{ name: "Bakı", region: "Bakı" }]);
  if (path === "/delivery-methods") return answer({ has_methods: methods.length > 0, methods });
  if (path.endsWith("/days")) return answer({ days: days.list }, days.status);
  if (path === "/orders") return answer(order.body, order.status);
  return answer({ "prod-1": { price: 50, available: 10 } });
});
const orders = () => fetchMock.mock.calls.filter(([u]) => String(u).endsWith("/orders")).map(([, init]) => JSON.parse(String(init?.body)) as Record<string, unknown>);
const press = () => fireEvent.submit(document.querySelector("#checkout-form")!);
const open = async (ready: string) => { render(React.createElement(CheckoutPage, { locale: "az" })); await screen.findByText(ready); };
const daySelect = () => screen.getByLabelText(/DeliveryTime.dayLabel/) as HTMLSelectElement;

const MORNING: Slot = { id: "11111111-1111-4111-8111-0000000000a1", start: "10:00", end: "14:00", full: false };
const EVENING: Slot = { id: "11111111-1111-4111-8111-0000000000a2", start: "18:00", end: "21:00", full: true };

beforeEach(() => {
  sessionStorage.clear();
  methods = [COURIER, PICKUP];
  days = { status: 200, list: [{ date: "2026-12-24", slots: [MORNING, EVENING] }, { date: "2026-12-25", slots: null }] };
  order = { status: 201, body: { success: true, orderId: "11111111-1111-4111-8111-111111111111", total: 50, delivery_fee: 0, promised_from: "2026-12-24", promised_to: "2026-12-24", delivery_time_choice: "date", delivery_slot_start: "10:00", delivery_slot_end: "14:00" } };
  fetchMock.mockClear();
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const pickupOn = async (day: string) => {
  await open("DeliveryTime.howLegend");
  fireEvent.click(screen.getByLabelText("DeliveryTime.pickup"));
  fireEvent.click(screen.getByLabelText("DeliveryTime.pickDay"));
  await waitFor(() => expect(daySelect().options).toHaveLength(3));
  fireEvent.change(daySelect(), { target: { value: day } });
};

describe("checkout: time windows (#617)", () => {
  it("asks for one of the day's windows and sends it with the day", async () => {
    await pickupOn("2026-12-24");
    expect(screen.getByText("DeliveryTime.slotLegend")).toBeTruthy();
    // The full window is listed, without a radio button.
    expect(screen.getByText("DeliveryTime.slotFull")).toBeTruthy();
    expect(screen.queryByLabelText("18:00–21:00")).toBeNull();
    press();
    expect(await screen.findByText("DeliveryTime.slotRequired")).toBeTruthy();
    expect(orders()).toHaveLength(0);
    fireEvent.click(screen.getByLabelText("10:00–14:00"));
    press();
    await screen.findByText("Checkout.orderAccepted");
    expect(orders()[0]).toMatchObject({ delivery_time: { choice: "date", date: "2026-12-24", slot_id: MORNING.id } });
    // The order received page shows the hours with the day.
    expect(screen.getByText("24 dekabr, cümə axşamı · 10:00–14:00")).toBeTruthy();
  });

  it("asks for no window on a day without hours", async () => {
    await pickupOn("2026-12-25");
    expect(screen.queryByText("DeliveryTime.slotLegend")).toBeNull();
    press();
    await screen.findByText("Checkout.orderAccepted");
    expect(orders()[0]!.delivery_time).toEqual({ choice: "date", date: "2026-12-25" });
  });

  it("keeps the day when the last place went to another order, and asks for other hours", async () => {
    order = { status: 409, body: { error: "delivery_slot_full", code: "OR022" } };
    await pickupOn("2026-12-24");
    fireEvent.click(screen.getByLabelText("10:00–14:00"));
    days.list = [{ date: "2026-12-24", slots: [{ ...MORNING, full: true }, { ...EVENING, full: false }] }];
    press();
    expect((await screen.findByRole("alert")).textContent).toBe("DeliveryTime.slotUnavailable");
    await waitFor(() => expect(screen.getByLabelText("18:00–21:00")).toBeTruthy());
    expect(daySelect().value).toBe("2026-12-24");
    expect(screen.queryByLabelText("10:00–14:00")).toBeNull();
  });
});
