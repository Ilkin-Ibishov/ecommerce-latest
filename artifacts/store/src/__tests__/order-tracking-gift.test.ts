// @vitest-environment jsdom
// #833: OrderTrackingPage hides payOnDeliveryChip for prepaid gifts; GiftOrdersSection disables recipient_pays when gift module is off.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import React from "react";
import { render, screen, cleanup } from "@testing-library/react";
import { Router as WouterRouter } from "wouter";
import { memoryLocation } from "wouter/memory-location";
import { I18nProvider } from "@/lib/i18n/context";

const m = vi.hoisted(() => ({
  userFetch: vi.fn(),
  useStoreSetting: vi.fn(),
}));

vi.mock("@/lib/usePageTitle", () => ({ usePageTitle: vi.fn() }));
vi.mock("@/lib/api", () => ({ apiUrl: (p: string) => `/api${p}` }));
vi.mock("@/lib/user-fetch", () => ({ userFetch: m.userFetch }));
vi.mock("@/lib/hooks/useDelayedFlag", () => ({ useDelayedFlag: () => false }));
vi.mock("@/lib/hooks/useStoreSetting", () => ({ useStoreSetting: m.useStoreSetting }));
vi.mock("@/lib/admin-fetch", () => ({ adminJson: vi.fn() }));

import OrderTrackingPage from "@/pages/storefront/OrderTrackingPage";
import { GiftOrdersSection } from "@/pages/admin/settings/GiftOrdersSection";

function makeOrder(overrides: Record<string, unknown> = {}) {
  return {
    id: "11111111-1111-4111-8111-111111111111",
    order_number: 1001,
    status: "pending",
    customer_name: "Aysel",
    customer_phone: "+994501234567",
    delivery_address: "Nizami 3",
    total_azn: 55,
    discount_azn: 0,
    delivery_fee_azn: 5,
    created_at: "2026-12-28T10:00:00Z",
    order_items: [],
    status_history: [],
    gift_payer: null,
    ...overrides,
  };
}

function renderTracking(order: Record<string, unknown>) {
  m.userFetch.mockResolvedValue({ ok: true, status: 200, json: async () => order });
  const { hook } = memoryLocation({ path: "/az/orders/11111111" });
  return render(
    React.createElement(WouterRouter, {
      hook,
      children: React.createElement(I18nProvider, {
        locale: "az",
        children: React.createElement(OrderTrackingPage, { locale: "az", shortId: "11111111" }),
      }),
    }),
  );
}

beforeEach(() => {
  vi.clearAllMocks();
});
afterEach(cleanup);

describe("OrderTrackingPage gift payment chip (#833)", () => {
  it("shows prepaid chip and hides pay-on-delivery chip for sender-paid gift", async () => {
    renderTracking(makeOrder({ gift_payer: "sender", total_azn: 1250, delivery_fee_azn: 5 }));
    expect(await screen.findByText("Qabaqcadan ödəniş: 1\u00a0250.00 AZN", { normalizer: (s) => s })).toBeTruthy();
    expect(screen.queryByText(/Çatdırılmada \d/)).toBeNull();
  });

  it("shows goods total chip when sender-paid gift has no delivery fee yet", async () => {
    renderTracking(makeOrder({ gift_payer: "sender", total_azn: 50, delivery_fee_azn: null }));
    expect(await screen.findByText("Məhsulların məbləği: 50.00 AZN")).toBeTruthy();
    expect(screen.queryByText(/Çatdırılmada \d/)).toBeNull();
  });

  it("shows pay-on-delivery chip for recipient-paid gift with known fee", async () => {
    renderTracking(makeOrder({ gift_payer: "recipient", total_azn: 55, delivery_fee_azn: 5 }));
    expect(await screen.findByText("Çatdırılmada 55.00 AZN")).toBeTruthy();
  });

  it("shows pay-on-delivery chip for ordinary orders", async () => {
    renderTracking(makeOrder({ gift_payer: null, total_azn: 55, delivery_fee_azn: 5 }));
    expect(await screen.findByText("Çatdırılmada 55.00 AZN")).toBeTruthy();
  });
});

describe("GiftOrdersSection switch guard (#833)", () => {
  it("disables recipient_pays_enabled and shows hint when gift module is off", () => {
    m.useStoreSetting.mockReturnValue("false");
    render(
      React.createElement(I18nProvider, {
        locale: "az",
        children: React.createElement(GiftOrdersSection),
      }),
    );
    const switches = screen.getAllByRole("switch") as HTMLButtonElement[];
    expect(switches[0].disabled).toBe(false);
    expect(switches[1].disabled).toBe(true);
    expect(screen.getByText("Əvvəl yuxarıdakı hədiyyə sifarişi modulunu açın.")).toBeTruthy();
  });

  it("enables recipient_pays_enabled when gift module is on", () => {
    m.useStoreSetting.mockReturnValue("true");
    render(
      React.createElement(I18nProvider, {
        locale: "az",
        children: React.createElement(GiftOrdersSection),
      }),
    );
    const switches = screen.getAllByRole("switch") as HTMLButtonElement[];
    expect(switches[1].disabled).toBe(false);
    expect(screen.queryByText("Əvvəl yuxarıdakı hədiyyə sifarişi modulunu açın.")).toBeNull();
  });
});
