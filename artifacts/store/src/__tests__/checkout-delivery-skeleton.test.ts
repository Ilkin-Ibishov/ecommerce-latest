// @vitest-environment jsdom
// #705: CheckoutPage reserves space with skeletons while delivery options load on mount, without flickering.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import React from "react";
import { render, screen, fireEvent, cleanup } from "@testing-library/react";

const m = vi.hoisted(() => ({
  cart: {
    items: [{ product_id: "prod-1", slug: "p", title: "Vase", price: 50, image: null, quantity: 1 }],
    subtotal: 50, sessionId: "sess_1", removeItem: vi.fn(), clearCart: vi.fn(), updateQty: vi.fn(), setPrice: vi.fn(),
  },
  settings: {
    settings: {
      delivery_fee_azn: null as number | null,
      free_delivery_threshold_azn: null as number | null,
      contact: { phone: "+994 12 555 44 33" },
      gift: { enabled: false, recipient_can_pay: false },
    },
    refreshSettings: vi.fn(),
  },
  delivery: {
    cities: [{ name: "Bakı", region: "Bakı" }],
    hasMethods: false,
    methods: [] as unknown[],
    loading: true,
    failed: false,
  },
  supabase: {
    auth: {
      getUser: async () => ({ data: { user: null } }),
      getSession: async () => ({ data: { session: null } }),
      onAuthStateChange: () => ({ data: { subscription: { unsubscribe: () => {} } } }),
    },
  },
}));

vi.mock("@/lib/i18n/context");
vi.mock("@/lib/api", () => ({ apiUrl: (p: string) => `/api${p}` }));
vi.mock("@/lib/cart/context", () => ({ useCart: () => m.cart }));
vi.mock("@/lib/settings/context", () => ({ useSettings: () => m.settings }));
vi.mock("@/lib/delivery", () => ({ useDeliveryOptions: () => m.delivery, feeOf: () => ({ fee: 5, remaining: null }) }));
vi.mock("@/lib/hooks/useProfile", () => ({ useProfile: () => ({ profile: null, updateProfile: vi.fn() }) }));
vi.mock("@/lib/supabase/client", () => ({ createClient: () => m.supabase }));
vi.mock("@/hooks/use-toast", () => ({ toastCouponApplied: vi.fn(), toast: vi.fn() }));

import CheckoutPage from "@/pages/storefront/CheckoutPage";

beforeEach(() => {
  sessionStorage.clear();
  localStorage.clear();
  m.delivery.loading = true;
  m.delivery.hasMethods = false;
  m.delivery.methods = [];
  vi.stubGlobal("fetch", vi.fn(async () => ({ ok: true, status: 200, json: async () => ({}) })));
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe("CheckoutPage delivery loading skeleton (#705)", () => {
  it("shows delivery section and sidebar fee skeletons while initial delivery options load, then keeps form mounted on refetch", () => {
    const { rerender } = render(React.createElement(CheckoutPage, { locale: "az" }));

    expect(screen.getByTestId("delivery-section-skeleton")).toBeTruthy();
    expect(screen.getByTestId("delivery-fee-skeleton")).toBeTruthy();
    expect(screen.queryByText("Checkout.deliveryToldAtConfirmation")).toBeNull();
    expect(screen.queryByText("Checkout.deliveryExplanation")).toBeNull();
    expect(document.querySelector("#checkout-address")).toBeNull();

    // Delivery options arrive with pickup + delivery methods.
    m.delivery.loading = false;
    m.delivery.hasMethods = true;
    m.delivery.methods = [
      { id: "m1", name: "Kuryer", price: 5, free_over: null, eta_min_days: 1, eta_max_days: 2, reach_all: true, is_pickup: false, cities: [] },
      { id: "m2", name: "Mağaza", price: 0, free_over: null, eta_min_days: null, eta_max_days: null, reach_all: true, is_pickup: true, cities: [] },
    ];
    rerender(React.createElement(CheckoutPage, { locale: "az" }));

    expect(screen.queryByTestId("delivery-section-skeleton")).toBeNull();
    expect(screen.queryByTestId("delivery-fee-skeleton")).toBeNull();
    expect(screen.getByText("DeliveryTime.howLegend")).toBeTruthy();
    expect(screen.getByText("Delivery.chooseMethod")).toBeTruthy();

    // Choosing delivery reveals the address field.
    fireEvent.click(screen.getByLabelText("DeliveryTime.delivery"));
    expect(document.querySelector("#checkout-address")).toBeTruthy();

    // Subsequent city-change refetch sets loading=true again, but the form must stay mounted.
    m.delivery.loading = true;
    rerender(React.createElement(CheckoutPage, { locale: "az" }));
    expect(screen.queryByTestId("delivery-section-skeleton")).toBeNull();
    expect(document.querySelector("#checkout-address")).toBeTruthy();
  });
});
