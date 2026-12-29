// @vitest-environment jsdom
// #705: CheckoutPage keeps a persisted savedAddressId selected after auth and saved addresses load.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import React from "react";
import { render, screen, waitFor, cleanup } from "@testing-library/react";

const m = vi.hoisted(() => ({
  authState: { user: null as { id: string } | null, authKnown: false },
  cart: {
    items: [{ product_id: "prod-1", slug: "p", title: "Vase", price: 50, image: null, quantity: 1 }],
    subtotal: 50, sessionId: "sess_1", removeItem: vi.fn(), clearCart: vi.fn(), updateQty: vi.fn(), setPrice: vi.fn(),
  },
  settings: {
    settings: {
      delivery_fee_azn: 5,
      free_delivery_threshold_azn: null,
      contact: { phone: "+994 12 555 44 33" },
      gift: { enabled: false, recipient_can_pay: false },
    },
    refreshSettings: vi.fn(),
  },
  delivery: { cities: [], hasMethods: false, methods: [] as unknown[], loading: false, failed: false },
  profile: { profile: { full_name: "Aysel", phone: "+994501234567" }, updateProfile: vi.fn() },
  supabase: {
    auth: {
      getUser: async () => ({ data: { user: m.authState.user } }),
      getSession: async () => ({ data: { session: m.authState.user ? { access_token: "tok" } : null } }),
      onAuthStateChange: () => ({ data: { subscription: { unsubscribe: () => {} } } }),
    },
  },
}));

vi.mock("@/lib/i18n/context");
vi.mock("@/lib/api", () => ({ apiUrl: (p: string) => `/api${p}` }));
vi.mock("@/lib/user-fetch", () => ({
  userFetch: (url: string, init?: RequestInit) => fetch(url, init),
}));
vi.mock("@/lib/auth/storefront-auth", () => ({
  useStorefrontAuth: () => m.authState,
}));
vi.mock("@/lib/cart/context", () => ({ useCart: () => m.cart }));
vi.mock("@/lib/settings/context", () => ({ useSettings: () => m.settings }));
vi.mock("@/lib/delivery", () => ({ useDeliveryOptions: () => m.delivery, feeOf: () => ({ fee: 5, remaining: null }) }));
vi.mock("@/lib/hooks/useProfile", () => ({ useProfile: () => m.profile }));
vi.mock("@/lib/supabase/client", () => ({ createClient: () => m.supabase }));
vi.mock("@/hooks/use-toast", () => ({ toastCouponApplied: vi.fn(), toast: vi.fn() }));

import CheckoutPage from "@/pages/storefront/CheckoutPage";

const savedAddresses = [
  { id: "a1", label: "İş", city: "Bakı", address_line: "Füzuli 10", is_default: false, last_used_at: "2026-12-19T10:00:00Z", building: null, entrance: null, floor: null, apartment: null, landmark: null },
  { id: "a2", label: "Əsas", city: "Bakı", address_line: "Nizami 3", is_default: true, last_used_at: "2026-12-20T10:00:00Z", building: null, entrance: null, floor: null, apartment: null, landmark: null },
];

beforeEach(() => {
  sessionStorage.clear();
  localStorage.clear();
  m.authState = { user: null, authKnown: false };
  vi.stubGlobal("fetch", vi.fn(async (url: string) => {
    const path = String(url).replace(/^.*\/api/, "");
    if (path === "/profile/addresses") return { ok: true, status: 200, json: async () => savedAddresses };
    if (path === "/products/prices") return { ok: true, status: 200, json: async () => ({ "prod-1": { price: 50, available: 10 } }) };
    return { ok: true, status: 200, json: async () => ({}) };
  }));
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe("CheckoutPage persisted savedAddressId (#705)", () => {
  it("keeps the persisted savedAddressId selected after auth resolves and addresses load", async () => {
    sessionStorage.setItem("checkout_form_draft", JSON.stringify({
      delivery_address: "Füzuli 10",
      city: "Bakı",
      savedAddressId: "a1",
    }));

    const { rerender } = render(React.createElement(CheckoutPage, { locale: "az" }));

    // Simulate auth resolving after initial render (null -> signed-in user).
    m.authState = { user: { id: "u-1" }, authKnown: true };
    rerender(React.createElement(CheckoutPage, { locale: "az" }));

    await waitFor(() => expect(screen.getByLabelText(/Füzuli 10/)).toBeTruthy());
    expect((screen.getByLabelText(/Füzuli 10/) as HTMLInputElement).checked).toBe(true);
    expect((screen.getByLabelText(/Nizami 3/) as HTMLInputElement).checked).toBe(false);
    expect((screen.getByLabelText("AddressBook.newAddress") as HTMLInputElement).checked).toBe(false);
  });
});
