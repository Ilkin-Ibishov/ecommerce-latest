// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import React from "react";
import { render, fireEvent, screen, cleanup } from "@testing-library/react";
import { DeliveryPicker } from "@/components/delivery/DeliveryPicker";
import type { DeliveryOptions } from "@/lib/delivery";
import { draftToBody, EMPTY_DRAFT } from "@/pages/admin/settings/DeliveryMethodForm";
import { CourierDeliveryCard, type CourierOrder } from "@/pages/admin/courier/CourierDeliveryCard";

const h = React.createElement;

vi.mock("@/lib/i18n/context");

afterEach(cleanup);

const options = (over: Partial<DeliveryOptions> = {}): DeliveryOptions => ({
  cities: [{ name: "Bakı", region: "Bakı" }, { name: "Gəncə", region: "Gəncə-Daşkəsən" }],
  hasMethods: true,
  methods: [{ id: "m1", name: "Kuryer", price: 5, free_over: 100, eta_min_days: 1, eta_max_days: 2, reach_all: false, is_pickup: false, cities: ["Bakı"] }],
  loading: false,
  failed: false,
  ...over,
});

describe("S10 DeliveryPicker", () => {
  it("shows nothing for a store with no methods (the old fee rule applies)", () => {
    const { container } = render(
      h(DeliveryPicker, { options: options({ hasMethods: false, methods: [] }), city: "", methodId: "", goods: 10, onCityChange: () => {}, onMethodChange: () => {} }),
    );
    expect(container.innerHTML).toBe("");
  });

  it("asks for a city first, then lists the methods with their fee", () => {
    const onCity = vi.fn();
    const { rerender } = render(
      h(DeliveryPicker, { options: options(), city: "", methodId: "", goods: 60, onCityChange: onCity, onMethodChange: () => {} }),
    );
    expect(screen.getByText("Delivery.chooseCityFirst")).toBeTruthy();
    fireEvent.change(screen.getByLabelText(/Delivery.cityLabel/), { target: { value: "Bakı" } });
    expect(onCity).toHaveBeenCalledWith("Bakı");
    const onMethod = vi.fn();
    rerender(h(DeliveryPicker, { options: options(), city: "Bakı", methodId: "", goods: 60, onCityChange: onCity, onMethodChange: onMethod }));
    expect(screen.getByText("5.00 AZN")).toBeTruthy();
    fireEvent.click(screen.getByRole("radio"));
    expect(onMethod).toHaveBeenCalledWith("m1");
  });

  it("suppresses the native select caret alongside the single custom chevron", () => {
    const { container } = render(
      h(DeliveryPicker, { options: options(), city: "", methodId: "", goods: 60, onCityChange: () => {}, onMethodChange: () => {} }),
    );
    const select = container.querySelector("select");
    expect(select).not.toBeNull();
    expect(select?.className).toContain("appearance-none");
    expect(select?.className).toContain("bg-none");
    expect(select?.className).toContain("[-webkit-appearance:none]");
    expect(container.querySelectorAll("svg.lucide-chevron-down")).toHaveLength(1);
  });

  it("says when no method reaches the chosen city", () => {
    render(h(DeliveryPicker, { options: options({ methods: [] }), city: "Gəncə", methodId: "", goods: 60, onCityChange: () => {}, onMethodChange: () => {} }));
    expect(screen.getByText("Delivery.noMethodForCity")).toBeTruthy();
  });
});

describe("S10 delivery method form", () => {
  it("refuses a method with no name, no cities or days the wrong way round", () => {
    expect(draftToBody(EMPTY_DRAFT).error).toBe("Admin.Delivery.err_name_required");
    expect(draftToBody({ ...EMPTY_DRAFT, name: "Kuryer" }).error).toBe("Admin.Delivery.err_no_cities");
    expect(draftToBody({ ...EMPTY_DRAFT, name: "K", reach_all: true, eta_min_days: "3", eta_max_days: "1" }).error).toBe("Admin.Delivery.err_eta");
    expect(draftToBody({ ...EMPTY_DRAFT, name: "K", reach_all: true, free_over: "0" }).error).toBe("Admin.Delivery.err_free_over");
  });

  it("builds the body the API takes", () => {
    const r = draftToBody({ ...EMPTY_DRAFT, name: " Kuryer ", price: "5", free_over: "100", cities: ["Bakı"] });
    expect(r.body).toEqual({
      name: "Kuryer", price: 5, free_over: 100, eta_min_days: null, eta_max_days: null,
      reach_all: false, kind: "own_courier", is_pickup: false, default_carrier_name: null, is_active: true, cities: ["Bakı"],
    });
  });

  it("sends the kind, with the default carrier only for external and post (#492)", () => {
    const base = { ...EMPTY_DRAFT, name: "Wolt", price: "4", reach_all: true };
    expect(draftToBody({ ...base, kind: "external", default_carrier_name: " Wolt " }).body).toMatchObject({
      kind: "external", is_pickup: false, default_carrier_name: "Wolt",
    });
    expect(draftToBody({ ...base, kind: "own_courier", default_carrier_name: "Wolt" }).body).toMatchObject({
      kind: "own_courier", default_carrier_name: null,
    });
    expect(draftToBody({ ...base, kind: "pickup" }).body).toMatchObject({ kind: "pickup", is_pickup: true });
    expect(draftToBody({ ...base, kind: "post", default_carrier_name: "x".repeat(61) }).error).toBe("Admin.Delivery.err_carrier");
  });
});

describe("S10 courier delivery card", () => {
  const order: CourierOrder = {
    id: "abcdef12-0000-4000-8000-000000000000", status: "shipped", customer_name: "Aysel", customer_phone: "+994501112233",
    delivery_address: "Nizami 1", city: "Bakı", delivery_method_name: "Kuryer", notes: null, courier_note: null,
    total: 45, to_collect: 40, items: [{ id: "i1", title: "Köynək", quantity: 2 }],
  };

  it("marks a delivery delivered only after the courier confirms", async () => {
    const act = vi.fn().mockResolvedValue(null);
    const confirm = vi.spyOn(window, "confirm").mockReturnValueOnce(false).mockReturnValueOnce(true);
    render(h(CourierDeliveryCard, { order, statusLabel: (st: string) => st, act }));
    expect(screen.getByText("Admin.Delivery.toCollect")).toBeTruthy();
    fireEvent.click(screen.getByText("Admin.Delivery.markDelivered"));
    expect(act).not.toHaveBeenCalled();
    fireEvent.click(screen.getByText("Admin.Delivery.markDelivered"));
    expect(act).toHaveBeenCalledWith(order.id, "status", { method: "POST", body: JSON.stringify({ status: "delivered" }) });
    confirm.mockRestore();
  });

  it("says when the customer expects the order, or the new day after a failed attempt (#508, #496)", () => {
    const promised = { ...order, delivery_time_choice: "date", promised_from: "2026-12-24", promised_to: "2026-12-24" };
    const card = (o: CourierOrder) => h(CourierDeliveryCard, { order: o, statusLabel: (st: string) => st, act: vi.fn() });
    const { container, rerender } = render(card(promised));
    expect(container.textContent).toContain("DeliveryTime.when: Thursday 24 December");
    rerender(card({ ...promised, next_delivery_date: "2026-12-28" }));
    expect(container.textContent).toContain("DeliveryTime.when: Monday 28 December");
    rerender(card(order));
    expect(container.textContent).not.toContain("DeliveryTime.when");
  });

  it("shows call and WhatsApp action links instead of the raw phone number", () => {
    render(h(CourierDeliveryCard, { order, statusLabel: (st: string) => st, act: vi.fn() }));
    expect(screen.queryByText("+994501112233")).toBeNull();
    const callLink = screen.getByRole("link", { name: /^Admin\.Delivery\.callCustomer/ });
    const waLink = screen.getByRole("link", { name: /^Admin\.Delivery\.whatsappCustomer/ });
    expect(callLink.getAttribute("href")).toBe("tel:+994501112233");
    expect(waLink.getAttribute("href")).toBe("https://wa.me/994501112233");
  });

  it("opens a map app picker for the delivery location", () => {
    render(h(CourierDeliveryCard, { order, statusLabel: (st: string) => st, act: vi.fn() }));
    const locationBtn = screen.getByRole("button", { name: /^Admin\.Delivery\.openInMaps/ });
    fireEvent.click(locationBtn);
    const encoded = encodeURIComponent("Bakı, Nizami 1");
    expect(screen.getByRole("link", { name: "Google Maps" }).getAttribute("href")).toBe(`https://www.google.com/maps/search/?api=1&query=${encoded}`);
    expect(screen.getByRole("link", { name: "Waze" }).getAttribute("href")).toBe(`https://waze.com/ul?q=${encoded}&navigate=yes`);
    expect(screen.getByRole("link", { name: "Yandex Maps" }).getAttribute("href")).toBe(`https://yandex.com/maps/?text=${encoded}`);
    expect(screen.getByRole("link", { name: "Apple Maps" }).getAttribute("href")).toBe(`https://maps.apple.com/?q=${encoded}`);
    expect(screen.getByRole("link", { name: "Admin.Delivery.otherMapApp" }).getAttribute("href")).toBe(`geo:0,0?q=${encoded}`);
  });
});
