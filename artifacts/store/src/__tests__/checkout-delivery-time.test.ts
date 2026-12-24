// @vitest-environment jsdom
// #506, #508: checkout asks how (pickup or delivery) and when (as soon as possible, or a day the server allows).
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
let days: { status: number; list: string[] };
let order: { status: number; body: unknown };
const fetchMock = vi.fn(async (url: string, _init?: RequestInit) => {
  const path = String(url).replace(/^.*\/api/, "");
  const answer = (body: unknown, status = 200) => ({ ok: status < 400, status, json: async () => body, text: async () => JSON.stringify(body) });
  if (path === "/delivery-cities") return answer([{ name: "Bakı", region: "Bakı" }]);
  if (path === "/delivery-methods") return answer({ has_methods: methods.length > 0, methods });
  if (path.endsWith("/days")) return answer({ days: days.list.map((date) => ({ date, slots: null })) }, days.status);
  if (path === "/orders") return answer(order.body, order.status);
  return answer({ "prod-1": { price: 50, available: 10 } });
});
const orders = () => fetchMock.mock.calls.filter(([u]) => String(u).endsWith("/orders")).map(([, init]) => JSON.parse(String(init?.body)) as Record<string, unknown>);
const press = () => fireEvent.submit(document.querySelector("#checkout-form")!);
const open = async (ready: string) => { render(React.createElement(CheckoutPage, { locale: "az" })); await screen.findByText(ready); };
const daySelect = () => screen.getByLabelText(/DeliveryTime.dayLabel/) as HTMLSelectElement;

beforeEach(() => {
  sessionStorage.clear();
  methods = [COURIER, PICKUP];
  days = { status: 200, list: ["2026-12-24", "2026-12-25"] };
  order = { status: 201, body: { success: true, orderId: "11111111-1111-4111-8111-111111111111", total: 50, delivery_fee: 0, promised_from: "2026-12-24", promised_to: "2026-12-24", delivery_time_choice: "date" } };
  fetchMock.mockClear();
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe("checkout: how and when (#508)", () => {
  it("chooses nothing for the customer, and asks for the way first", async () => {
    await open("DeliveryTime.howLegend");
    expect([...document.querySelectorAll<HTMLInputElement>('input[type="radio"]')].filter((r) => r.checked)).toHaveLength(0);
    expect(document.querySelector("#checkout-address")).toBeNull();
    press();
    expect(await screen.findByText("DeliveryTime.howRequired")).toBeTruthy();
    expect(orders()).toHaveLength(0);
  });

  it("orders a pickup on a chosen day without a city or an address", async () => {
    await open("DeliveryTime.howLegend");
    fireEvent.click(screen.getByLabelText("DeliveryTime.pickup"));
    expect(document.querySelector("#checkout-address")).toBeNull();
    expect(screen.queryByText("Delivery.cityLabel")).toBeNull();
    press();
    expect(await screen.findByText("DeliveryTime.whenRequired")).toBeTruthy();
    fireEvent.click(screen.getByLabelText("DeliveryTime.pickDay"));
    await waitFor(() => expect(daySelect().options).toHaveLength(3));
    press();
    expect(await screen.findByText("DeliveryTime.dayRequired")).toBeTruthy();
    fireEvent.change(daySelect(), { target: { value: "2026-12-24" } });
    press();
    await screen.findByText("Checkout.orderAccepted");
    expect(orders()).toHaveLength(1);
    expect(orders()[0]).toMatchObject({ delivery_method_id: "pickup", delivery_time: { choice: "date", date: "2026-12-24" } });
    expect(orders()[0]).not.toHaveProperty("city");
    expect(screen.getByText("24 dekabr, cümə axşamı")).toBeTruthy();
    expect(screen.getByText("DeliveryTime.payAtPickup")).toBeTruthy();
  });

  it("orders a delivery as soon as possible, with the method's dates beside it", async () => {
    await open("DeliveryTime.howLegend");
    fireEvent.click(screen.getByLabelText("DeliveryTime.delivery"));
    fireEvent.change(screen.getByLabelText(/Delivery.cityLabel/), { target: { value: "Bakı" } });
    fireEvent.click(screen.getByLabelText(/kuryer/));
    fireEvent.change(document.querySelector("#checkout-address")!, { target: { value: "Nizami 3" } });
    fireEvent.click(screen.getByLabelText(/DeliveryTime.asap/));
    expect(screen.getByText("23–24 dekabr")).toBeTruthy();
    press();
    await screen.findByText("Checkout.orderAccepted");
    expect(orders()[0]).toMatchObject({ city: "Bakı", delivery_method_id: "kuryer", delivery_address: "Nizami 3", delivery_time: { choice: "asap" } });
  });

  it("does not ask how when the store offers one way only", async () => {
    methods = [PICKUP];
    await open("DeliveryTime.whenLegend");
    expect(screen.queryByText("DeliveryTime.howLegend")).toBeNull();
    cleanup();
    methods = [COURIER];
    await open("Delivery.chooseCityFirst");
    expect(screen.queryByText("DeliveryTime.howLegend")).toBeNull();
  });

  it("asks a store without delivery methods for nothing new", async () => {
    methods = [];
    await open("Checkout.addressLabel");
    fireEvent.change(document.querySelector("#checkout-address")!, { target: { value: "Nizami 3" } });
    await waitFor(() => expect(fetchMock.mock.calls.some(([u]) => String(u).endsWith("/delivery-methods"))).toBe(true));
    press();
    await screen.findByText("Checkout.orderAccepted");
    expect(orders()[0]).not.toHaveProperty("delivery_time");
  });

  it("keeps the form when the day is refused, loads the days again and asks for another", async () => {
    sessionStorage.setItem("checkout_form_draft", JSON.stringify({ way: "pickup", time: { choice: "date", date: "2026-12-24" } }));
    order = { status: 409, body: { error: "delivery_date_unavailable", code: "OR021" } };
    await open("DeliveryTime.howLegend");
    await waitFor(() => expect(daySelect().value).toBe("2026-12-24"));
    days.list = ["2026-12-25"];
    press();
    expect((await screen.findByRole("alert")).textContent).toBe("DeliveryTime.dayUnavailable");
    await waitFor(() => expect(daySelect().options).toHaveLength(2));
    expect(daySelect().value).toBe("");
    expect(cart.items).toHaveLength(1);
  });

  it("drops a saved day the store no longer offers, and still takes an order when the days do not load", async () => {
    sessionStorage.setItem("checkout_form_draft", JSON.stringify({ way: "pickup", time: { choice: "date", date: "2026-12-01" } }));
    await open("DeliveryTime.howLegend");
    await waitFor(() => expect(daySelect().value).toBe(""));
    cleanup();
    days.status = 500;
    await open("DeliveryTime.howLegend");
    expect(await screen.findByText("DeliveryTime.loadFailed")).toBeTruthy();
    fireEvent.click(screen.getByLabelText("DeliveryTime.asap"));
    press();
    await screen.findByText("Checkout.orderAccepted");
    expect(orders()[0]).toMatchObject({ delivery_time: { choice: "asap" } });
  });
});
