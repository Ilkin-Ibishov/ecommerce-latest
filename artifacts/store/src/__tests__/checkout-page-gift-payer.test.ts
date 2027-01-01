// @vitest-environment jsdom
// #833: CheckoutPage passes the placed gift payer ("sender" or "recipient") to CheckoutSuccess.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import React from "react";
import { render, fireEvent, screen, cleanup } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

const m = vi.hoisted(() => {
  const phone = "+994501234567";
  const auth = {
    token: "tok" as string | null,
    listeners: new Set<(event: string, session: unknown) => void>(),
  };
  const updateProfile = vi.fn(async () => true);
  return {
    phone,
    auth,
    updateProfile,
    cart: {
      items: [{ product_id: "prod-1", slug: "p", title: "Vase", price: 50, image: null, quantity: 1 }],
      subtotal: 50, sessionId: "sess_1", removeItem: vi.fn(), clearCart: vi.fn(), updateQty: vi.fn(), setPrice: vi.fn(),
    },
    settings: {
      settings: {
        delivery_fee_azn: 5,
        free_delivery_threshold_azn: null,
        contact: { phone: "+994 12 555 44 33" },
        gift: { enabled: true, recipient_can_pay: true },
      },
      refreshSettings: vi.fn(),
    },
    delivery: { cities: [], hasMethods: false, methods: [] as unknown[], loading: false, failed: false },
    feeResult: { fee: 5, remaining: null },
    profileResult: { profile: { full_name: "Aysel", phone }, updateProfile },
    supabase: {
      auth: {
        getUser: async () => ({ data: { user: auth.token ? { id: "u-1" } : null } }),
        getSession: async () => ({ data: { session: auth.token ? { access_token: auth.token } : null } }),
        onAuthStateChange: (fn: (event: string, session: unknown) => void) => {
          auth.listeners.add(fn);
          return { data: { subscription: { unsubscribe: () => auth.listeners.delete(fn) } } };
        },
      },
    },
  };
});

vi.mock("@/lib/i18n/context");
vi.mock("@/lib/api", () => ({ apiUrl: (p: string) => `/api${p}` }));
vi.mock("@/lib/cart/context", () => ({ useCart: () => m.cart }));
vi.mock("@/lib/settings/context", () => ({ useSettings: () => m.settings }));
vi.mock("@/lib/delivery", () => ({ useDeliveryOptions: () => m.delivery, feeOf: () => m.feeResult }));
vi.mock("@/lib/hooks/useProfile", () => ({ useProfile: () => m.profileResult }));
vi.mock("@/lib/supabase/client", () => ({ createClient: () => m.supabase }));
vi.mock("@/hooks/use-toast", () => ({ toastCouponApplied: vi.fn(), toast: vi.fn() }));

import CheckoutPage from "@/pages/storefront/CheckoutPage";
import { readGiftIntent, setGiftIntent } from "@/lib/cart/gift-intent";

const fetchMock = vi.fn(async (url: string, _init?: RequestInit) => {
  const path = String(url).replace(/^.*\/api/, "");
  if (path === "/products/prices") return { ok: true, status: 200, json: async () => ({ "prod-1": { price: 50, available: 10 } }) };
  if (path === "/profile/addresses") return { ok: true, status: 200, json: async () => [] };
  if (path === "/orders") {
    return {
      ok: true,
      status: 201,
      json: async () => ({
        success: true,
        orderId: "11111111-1111-4111-8111-111111111111",
        order_number: 1001,
        total: 55,
        delivery_fee: 5,
        customer_phone: m.phone,
      }),
    };
  }
  return { ok: true, status: 200, json: async () => ({}) };
});

beforeEach(() => {
  sessionStorage.clear();
  localStorage.clear();
  fetchMock.mockClear();
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const type = (selector: string, value: string) => fireEvent.change(document.querySelector(selector)!, { target: { value } });

async function placeGiftOrder(payer: "sender" | "recipient", client = new QueryClient()) {
  render(React.createElement(QueryClientProvider, { client, children: React.createElement(CheckoutPage, { locale: "az" }) }));
  await screen.findByText("StoreBuy.gift.switch");
  fireEvent.click(screen.getByRole("switch", { name: "StoreBuy.gift.switch" }));
  fireEvent.change(screen.getByLabelText(/StoreBuy\.gift\.recipientName/), { target: { value: "Leyla" } });
  fireEvent.change(screen.getByLabelText(/StoreBuy\.gift\.recipientPhone/), { target: { value: "050 555 66 77" } });
  if (payer === "recipient") {
    fireEvent.click(screen.getByText("StoreBuy.gift.payerRecipient"));
  }
  type("#checkout-address", "Nizami 3");
  fireEvent.submit(document.querySelector("#checkout-form")!);
  await screen.findByText("Checkout.orderAccepted");
}

describe("CheckoutPage passes gift payer to CheckoutSuccess (#833)", () => {
  it("passes sender-pays to CheckoutSuccess and shows prepaid chip", async () => {
    await placeGiftOrder("sender");
    expect(screen.getByText("StoreBuy.gift.paySenderHint")).toBeTruthy();
    expect(screen.getByText("StoreBuy.gift.paySenderTitle: 55.00 AZN")).toBeTruthy();
    expect(screen.queryByText(/payOnDeliveryChip/)).toBeNull();
  });

  it("passes recipient-pays to CheckoutSuccess without duplicating the recipient hint", async () => {
    await placeGiftOrder("recipient");
    expect(screen.getAllByText("StoreBuy.gift.payRecipientHint")).toHaveLength(1);
    expect(screen.getByText("StoreBuy.checkout.next.deliveredPrepaidHint")).toBeTruthy();
    expect(screen.getByText("StoreBuy.checkout.payOnDeliveryChip")).toBeTruthy();
  });
});

describe("CheckoutPage after an order", () => {
  it("marks the cached product and home reads out of date (stock changed)", async () => {
    const client = new QueryClient();
    client.setQueryData(["storefront", "availability", "prod-1"], []);
    client.setQueryData(["storefront", "home-shelves"], {});
    await placeGiftOrder("sender", client);
    expect(client.getQueryState(["storefront", "availability", "prod-1"])?.isInvalidated).toBe(true);
    expect(client.getQueryState(["storefront", "home-shelves"])?.isInvalidated).toBe(true);
  });
});

describe("CheckoutPage and the cart's gift choice (#913)", () => {
  const renderCheckout = () =>
    render(React.createElement(QueryClientProvider, { client: new QueryClient(), children: React.createElement(CheckoutPage, { locale: "az" }) }));

  it("opens with the gift block on when the buyer chose it in the cart", async () => {
    setGiftIntent(true);
    renderCheckout();
    const sw = await screen.findByRole("switch", { name: "StoreBuy.gift.switch" });
    expect(sw.getAttribute("aria-checked")).toBe("true");
    expect(screen.getByLabelText(/StoreBuy\.gift\.recipientName/)).toBeTruthy();
  });

  it("turning the gift off at checkout turns the cart's choice off too", async () => {
    setGiftIntent(true);
    renderCheckout();
    fireEvent.click(await screen.findByRole("switch", { name: "StoreBuy.gift.switch" }));
    expect(readGiftIntent()).toBe(false);
  });

  it("does not use the buyer's own saved address for a gift chosen in the cart", async () => {
    const own = { id: "a-1", label: null, city: null, address_line: "Buyer St 1", is_default: true, last_used_at: "2026-12-30T10:00:00Z",
      lat: 40.4, lng: 49.8 };
    const base = fetchMock.getMockImplementation()!;
    fetchMock.mockImplementation(async (url: string, init?: RequestInit) =>
      String(url).endsWith("/profile/addresses") ? { ok: true, status: 200, json: async () => [own] } as never : base(url, init));
    try {
      renderCheckout();
      await screen.findByDisplayValue("Buyer St 1"); // an ordinary order takes the default address
      cleanup();
      setGiftIntent(true);
      renderCheckout();
      await screen.findByRole("switch", { name: "StoreBuy.gift.switch" });
      await new Promise((r) => setTimeout(r, 50));
      expect((document.querySelector("#checkout-address") as HTMLInputElement).value).toBe("");
      fireEvent.change(screen.getByLabelText(/StoreBuy\.gift\.recipientName/), { target: { value: "Leyla" } });
      fireEvent.change(screen.getByLabelText(/StoreBuy\.gift\.recipientPhone/), { target: { value: "050 555 66 77" } });
      type("#checkout-address", "Nizami 3");
      fireEvent.submit(document.querySelector("#checkout-form")!);
      await screen.findByText("Checkout.orderAccepted");
      const body = JSON.parse(String(fetchMock.mock.calls.find(([url]) => String(url).endsWith("/orders"))?.[1]?.body ?? "{}"));
      expect(body.customer_address_id).toBeUndefined();
      expect(body.delivery_location).toBeUndefined();
    } finally {
      fetchMock.mockImplementation(base);
    }
  });

  it("clears the choice once the order is placed", async () => {
    setGiftIntent(true);
    renderCheckout();
    await screen.findByRole("switch", { name: "StoreBuy.gift.switch" });
    fireEvent.change(screen.getByLabelText(/StoreBuy\.gift\.recipientName/), { target: { value: "Leyla" } });
    fireEvent.change(screen.getByLabelText(/StoreBuy\.gift\.recipientPhone/), { target: { value: "050 555 66 77" } });
    type("#checkout-address", "Nizami 3");
    fireEvent.submit(document.querySelector("#checkout-form")!);
    await screen.findByText("Checkout.orderAccepted");
    expect(readGiftIntent()).toBe(false);
    const body = JSON.parse(String(fetchMock.mock.calls.find(([url]) => String(url).endsWith("/orders"))?.[1]?.body ?? "{}"));
    expect(body.gift?.recipient_name).toBe("Leyla");
  });
});

describe("CheckoutPage packaging (#913)", () => {
  const wrap = { product_id: "p-wrap", title: "Qablaşdırma", options: [
    { variant_id: "v-std", label: "Standart", price: 0 },
    { variant_id: "v-box", label: "Premium qutu", price: 12 },
  ] };

  it("lists no packaging, then each choice, and sends the pick with a total that counts it", async () => {
    const gift = m.settings.settings.gift as Record<string, unknown>;
    gift.wrap = wrap;
    try {
      setGiftIntent(true);
      render(React.createElement(QueryClientProvider, { client: new QueryClient(), children: React.createElement(CheckoutPage, { locale: "az" }) }));
      await screen.findByRole("switch", { name: "StoreBuy.gift.switch" });
      expect((screen.getByRole("radio", { name: "StoreBuy.gift.wrapNone" }) as HTMLInputElement).checked).toBe(true);
      expect(screen.getByText("StoreBuy.gift.wrapFree")).toBeTruthy();
      fireEvent.click(screen.getByRole("radio", { name: /Premium qutu/ }));
      expect(await screen.findByText("StoreBuy.gift.wrapLine · Premium qutu")).toBeTruthy();
      fireEvent.change(screen.getByLabelText(/StoreBuy\.gift\.recipientName/), { target: { value: "Leyla" } });
      fireEvent.change(screen.getByLabelText(/StoreBuy\.gift\.recipientPhone/), { target: { value: "050 555 66 77" } });
      type("#checkout-address", "Nizami 3");
      fireEvent.submit(document.querySelector("#checkout-form")!);
      await screen.findByText("Checkout.orderAccepted");
      const body = JSON.parse(String(fetchMock.mock.calls.find(([url]) => String(url).endsWith("/orders"))?.[1]?.body ?? "{}"));
      expect(body.gift?.wrap_variant_id).toBe("v-box");
      expect(body.displayed_total).toBe(62);
      expect(body.items).toHaveLength(1);
    } finally {
      delete gift.wrap;
    }
  });
});
