// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import React from "react";
import { render, screen, waitFor, fireEvent, cleanup } from "@testing-library/react";
import { Router as WouterRouter } from "wouter";
import { memoryLocation } from "wouter/memory-location";

const uiMocks = vi.hoisted(() => ({
  adminJsonSpy: vi.fn(),
  profile: { full_name: "Aysel", phone: "+994501112233", default_address: "Baku" },
  stableCart: {
    items: [{ product_id: "prod-1", title: "Phone", price: 50, quantity: 1 }],
    subtotal: 50,
    removeItem: vi.fn(),
    clearCart: vi.fn(),
    updateQty: vi.fn(),
    setPrice: vi.fn(),
  },
  stableSettings: {
    settings: { delivery_fee_azn: null, free_delivery_threshold_azn: null, contact: {} },
    refreshSettings: vi.fn(),
  },
  stableDelivery: { hasMethods: false, methods: [], loading: false },
  stableSupabase: {
    auth: {
      getUser: async () => ({ data: { user: { id: "u-1" } } }),
      getSession: async () => ({ data: { session: { access_token: "tok" } } }),
      onAuthStateChange: () => ({ data: { subscription: { unsubscribe: vi.fn() } } }),
    },
  },
}));

vi.mock("@/lib/admin-fetch", async (orig) => ({
  ...(await orig<typeof import("@/lib/admin-fetch")>()),
  adminJson: uiMocks.adminJsonSpy,
}));
vi.mock("@/lib/api", () => ({ apiUrl: (p: string) => `/api${p}` }));
vi.mock("@/lib/i18n/context");
vi.mock("@/lib/cart/context", () => ({
  useCart: () => uiMocks.stableCart,
}));
vi.mock("@/lib/settings/context", () => ({
  useSettings: () => uiMocks.stableSettings,
}));
vi.mock("@/lib/delivery", () => ({
  useDeliveryOptions: () => uiMocks.stableDelivery,
  feeOf: () => ({ fee: 0, freeOver: null }),
}));
vi.mock("@/lib/hooks/useProfile", () => ({
  useProfile: () => ({ profile: uiMocks.profile }),
}));
vi.mock("@/lib/supabase/client", () => ({
  createClient: () => uiMocks.stableSupabase,
}));
vi.mock("@/components/auth/LoginModal", () => ({ LoginModal: () => null }));
vi.mock("@/hooks/use-toast", () => ({ toastCouponApplied: vi.fn(), toast: vi.fn() }));

import CheckoutPage from "@/pages/storefront/CheckoutPage";
import { buildQueue } from "@/pages/admin/dashboard/queue-items";
import { EMPTY_KPIS } from "@/components/admin/dashboard/dashboard-summary";
import { AgedOrderHoldsView } from "@/components/admin/AgedOrderHoldsView";
import { formatPhone, isValidPhone } from "@/components/auth/login-flow";

beforeEach(() => {
  uiMocks.adminJsonSpy.mockReset();
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("#440 UI: verified phone checkout, Today queue, and Orders aged holds", () => {
  it("CheckoutPage locks phone readOnly when signed in with profile.phone and shows localized 429 error", async () => {
    const fetchMock = vi.fn().mockImplementation(async (url: string) => {
      if (String(url).includes("/products/prices")) {
        return { ok: true, status: 200, json: async () => ({ "prod-1": { price: 50, available: 10 } }) };
      }
      return { ok: false, status: 429, json: async () => ({ error: "too_many_pending_orders" }) };
    });
    vi.stubGlobal("fetch", fetchMock);

    const { container } = render(React.createElement(CheckoutPage, { locale: "en" }));
    await waitFor(() => {
      const phoneInput = container.querySelector<HTMLInputElement>("#checkout-phone");
      expect(phoneInput?.readOnly).toBe(true);
      expect(phoneInput?.value).toBe("+994501112233");
    });
    expect(container.textContent).toContain("Checkout.verifiedPhoneHint");

    // #501: the address comes from the address book, not profile.default_address, so the test types it.
    fireEvent.change(container.querySelector("#checkout-address")!, { target: { value: "Baku" } });
    const form = container.querySelector("form")!;
    fireEvent.submit(form);
    await waitFor(() => {
      expect(screen.getByRole("alert").textContent).toContain("Checkout.tooManyPendingOrders");
    });
    const orderCall = fetchMock.mock.calls.find(([u]) => String(u).includes("/orders"));
    const sentBody = JSON.parse(String((orderCall?.[1] as RequestInit | undefined)?.body ?? "{}")) as Record<string, unknown>;
    expect("customer_phone" in sentBody).toBe(false);
    expect(isValidPhone(formatPhone("991234567"))).toBe(true);
  });

  it("buildQueue adds aged-order-holds item linking to /admin/orders?view=aged_holds", () => {
    const items = buildQueue((k) => k, EMPTY_KPIS, [], null, [], 4);
    const aged = items.find((i) => i.id === "aged-order-holds");
    expect(aged).toBeDefined();
    expect(aged?.href).toBe("/admin/orders?view=aged_holds");
  });

  it("AgedOrderHoldsView loads aged holds from /admin/orders/aged-holds and renders hold age + no_answer badge", async () => {
    uiMocks.adminJsonSpy.mockResolvedValue({
      items: [{
        id: "11111111-1111-4111-8111-111111111111",
        status: "pending",
        source: "online",
        customer_name: "Lala",
        customer_phone: "+994507778899",
        total_azn: 80,
        created_at: "2026-12-14T10:00:00Z",
        oldest_hold_at: "2026-12-14T10:00:00Z",
        held_units: 2,
        held_lines: 1,
        age_hours: 52,
        unanswered_calls: 3,
        no_answer: true,
      }],
      total: 1,
      hours: 48,
    });
    const loc = memoryLocation({ path: "/admin/orders?view=aged_holds", record: true });
    render(
      React.createElement(
        WouterRouter,
        { hook: loc.hook },
        React.createElement(AgedOrderHoldsView, { hours: "48" }),
      ),
    );
    await waitFor(() => expect(screen.getByText("#11111111")).toBeTruthy());
    expect(screen.getByText("Admin.OrderDesk.markNoAnswer")).toBeTruthy();
    expect(uiMocks.adminJsonSpy).toHaveBeenCalledWith(
      "/api/admin/orders/aged-holds?hours=48&limit=25&offset=0",
      expect.any(Object),
    );
    fireEvent.change(screen.getByLabelText("Admin.Orders.agedHoldsThreshold"), { target: { value: "72" } });
    expect(loc.history).toContain("/admin/orders?view=aged_holds&hours=72");
  });
});
