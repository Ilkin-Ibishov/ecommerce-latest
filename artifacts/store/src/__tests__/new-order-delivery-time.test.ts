// @vitest-environment jsdom
// #508: the phone and WhatsApp order form asks how and when with the same questions and rules as checkout.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import React from "react";
import { render, fireEvent, screen, cleanup, waitFor } from "@testing-library/react";
import { jsonResponse as json } from "@/__tests__/helpers/http";
import { addCalendarDays, bakuTodayIso } from "@workspace/common";
import { agreedWindowOf } from "@/pages/admin/new-order/useNewOrder";

const mocks = vi.hoisted(() => ({ adminFetchSpy: vi.fn(), navigateSpy: vi.fn() }));
vi.mock("@/lib/admin-fetch", async () => {
  const { adminJsonOver } = await import("./helpers/http");
  return { adminFetch: mocks.adminFetchSpy, adminJson: adminJsonOver(mocks.adminFetchSpy) };
});
vi.mock("@/lib/api", () => ({ apiUrl: (p: string) => `/api${p}` }));
vi.mock("@/lib/i18n/context");
vi.mock("wouter", () => ({
  Link: ({ children, href }: { children: React.ReactNode; href: string }) => React.createElement("a", { href }, children),
  useLocation: () => ["/admin/orders/new", mocks.navigateSpy],
}));

import NewOrderPage from "@/pages/admin/NewOrderPage";

const ITEM = {
  variant_id: "11111111-1111-4111-8111-111111111111", product_id: "22222222-2222-4222-8222-222222222222", sku: "TS-1",
  title: "Köynək", image: null, options: [], price: 25, on_hand: 5, available: 4, reserved_quantity: 0, pack_quantity: 1, reservations: [],
};
const DAY_1 = addCalendarDays(bakuTodayIso(), 1);
const DAY_2 = addCalendarDays(bakuTodayIso(), 2);
const method = (id: string, over: Record<string, unknown> = {}) => ({
  id, name: id, price: 5, free_over: null, eta_min_days: 1, eta_max_days: 2, reach_all: false, is_pickup: false, cities: ["Bakı"],
  promised_from: DAY_1, promised_to: DAY_2, ...over,
});
const COURIER = method("kuryer");
const PICKUP = method("pickup", { price: 0, reach_all: true, is_pickup: true, cities: [], promised_from: null, promised_to: null });

let methods: unknown[];
let dayList: string[];
let placed: { status: number; body: unknown };
const publicFetch = vi.fn(async (url: string) => {
  const path = String(url).replace(/^.*\/api/, "");
  const answer = (body: unknown) => ({ ok: true, status: 200, json: async () => body, text: async () => JSON.stringify(body) });
  if (path === "/delivery-cities") return answer([{ name: "Bakı", region: "Bakı" }]);
  if (path.startsWith("/delivery-methods") && path.endsWith("/days")) return answer({ days: dayList.map((date) => ({ date, slots: null })) });
  if (path.startsWith("/delivery-methods")) return answer({ has_methods: methods.length > 0, methods });
  return answer({});
});
const saved = () => mocks.adminFetchSpy.mock.calls
  .filter(([u]) => String(u).endsWith("/admin/orders/manual"))
  .map(([, init]) => JSON.parse(String((init as RequestInit).body)) as Record<string, unknown>);

beforeEach(() => {
  vi.clearAllMocks();
  methods = [COURIER, PICKUP];
  dayList = [DAY_1, DAY_2];
  placed = { status: 201, body: { order_id: "33333333-3333-4333-8333-333333333333", total: 25, delivery_fee: 0, customer_linked: false } };
  mocks.adminFetchSpy.mockImplementation(async (url: string) => (String(url).includes("/admin/counter/lookup")
    ? json({ matched_by: "search", items: [ITEM] })
    : json(placed.body, placed.status)));
  vi.stubGlobal("fetch", publicFetch);
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

async function fillCustomerAndLine() {
  render(React.createElement(NewOrderPage));
  await screen.findByText("Admin.OrderDesk.howLegend");
  fireEvent.change(screen.getByLabelText(/Admin.OrderDesk.customerName/), { target: { value: "Aysel" } });
  fireEvent.change(screen.getByLabelText(/Admin.OrderDesk.customerPhone/), { target: { value: "+994501112233" } });
  fireEvent.change(screen.getByLabelText("Admin.OrderDesk.searchLabel"), { target: { value: "köynək" } });
  fireEvent.click(await screen.findByRole("button", { name: "Admin.OrderDesk.add" }, { timeout: 2000 }));
}
const save = () => fireEvent.click(screen.getByRole("button", { name: "Admin.OrderDesk.save" }));
const daySelect = () => screen.getByLabelText(/DeliveryTime.dayLabel/) as HTMLSelectElement;

describe("phone order: how and when (#508)", () => {
  it("places a pickup on a chosen day with agreed hours, without a city or an address", async () => {
    await fillCustomerAndLine();
    expect(screen.queryByLabelText(/Admin.OrderDesk.address/)).toBeNull();
    fireEvent.click(screen.getByLabelText("Admin.OrderDesk.wayPickup"));
    expect(screen.queryByLabelText(/Admin.OrderDesk.address/)).toBeNull();
    expect(screen.queryByText("Delivery.cityLabel")).toBeNull();
    save();
    expect(await screen.findByText("DeliveryTime.whenRequired")).toBeTruthy();
    expect(saved()).toHaveLength(0);

    fireEvent.click(screen.getByLabelText("DeliveryTime.pickDay"));
    await waitFor(() => expect(daySelect().options).toHaveLength(3));
    fireEvent.change(daySelect(), { target: { value: DAY_2 } });
    fireEvent.change(screen.getByLabelText("DeliveryTime.agreedWindowFrom"), { target: { value: "14:00" } });
    fireEvent.change(screen.getByLabelText("DeliveryTime.agreedWindowTo"), { target: { value: "18:00" } });
    save();
    await waitFor(() => expect(mocks.navigateSpy).toHaveBeenCalled());
    expect(saved()[0]).toMatchObject({
      delivery_method_id: "pickup",
      delivery_time: { choice: "date", date: DAY_2 },
      delivery_window: { date: DAY_2, start: "14:00", end: "18:00" },
    });
    expect(saved()[0]).not.toHaveProperty("city");
    expect(saved()[0]).not.toHaveProperty("delivery_address");
  });

  it("places a delivery as soon as possible, with its city and address and no agreed window", async () => {
    await fillCustomerAndLine();
    fireEvent.click(screen.getByLabelText("Admin.OrderDesk.wayDelivery"));
    fireEvent.change(screen.getByLabelText(/Delivery.cityLabel/), { target: { value: "Bakı" } });
    fireEvent.click(screen.getByLabelText(/kuryer/));
    fireEvent.change(screen.getByLabelText(/Admin.OrderDesk.address/), { target: { value: "Nizami 3" } });
    fireEvent.click(screen.getByLabelText(/DeliveryTime.asap/));
    expect(screen.queryByLabelText("DeliveryTime.agreedWindowFrom")).toBeNull();
    save();
    await waitFor(() => expect(saved()).toHaveLength(1));
    expect(saved()[0]).toMatchObject({ city: "Bakı", delivery_method_id: "kuryer", delivery_address: "Nizami 3", delivery_time: { choice: "asap" } });
    expect(saved()[0]).not.toHaveProperty("delivery_window");
  });

  it("clears a day the server refuses and asks for another", async () => {
    placed = { status: 409, body: { error: "delivery_date_unavailable", code: "OR021" } };
    await fillCustomerAndLine();
    fireEvent.click(screen.getByLabelText("Admin.OrderDesk.wayPickup"));
    fireEvent.click(screen.getByLabelText("DeliveryTime.pickDay"));
    await waitFor(() => expect(daySelect().options).toHaveLength(3));
    fireEvent.change(daySelect(), { target: { value: DAY_1 } });
    dayList = [DAY_2];
    save();
    expect(await screen.findByText("DeliveryTime.dayUnavailable")).toBeTruthy();
    await waitFor(() => expect(daySelect().options).toHaveLength(2));
    expect(daySelect().value).toBe("");
  });

  it("keeps the free day and hours on a store without delivery methods (#614)", async () => {
    methods = [];
    render(React.createElement(NewOrderPage));
    expect(await screen.findByLabelText(/Admin.OrderDesk.address/)).toBeTruthy();
    await waitFor(() => expect(screen.getByLabelText(/DeliveryTime.dayLabel/)).toBeTruthy());
    expect(screen.queryByText("Admin.OrderDesk.howLegend")).toBeNull();
    expect(screen.queryByText("Admin.OrderDesk.whenLegend")).toBeNull();
  });
});

describe("agreedWindowOf (#508, #614)", () => {
  const hours = { date: "", start: "10:00", end: "12:00" };
  it("takes the typed day on a store without methods", () => {
    expect(agreedWindowOf({ ...hours, date: "2026-12-30" }, null)).toEqual({ ...hours, date: "2026-12-30" });
    expect(agreedWindowOf({ date: "", start: "", end: "" }, null)).toBeNull();
  });
  it("puts typed hours on the time answer's day, and sends none for as soon as possible or no hours", () => {
    expect(agreedWindowOf(hours, { choice: "date", date: "2026-12-25" })).toEqual({ ...hours, date: "2026-12-25" });
    expect(agreedWindowOf(hours, { choice: "asap", date: "" })).toBeNull();
    expect(agreedWindowOf({ date: "", start: "", end: "" }, { choice: "date", date: "2026-12-25" })).toBeNull();
  });
});
