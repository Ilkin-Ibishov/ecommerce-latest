// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import React from "react";
import { render, cleanup, waitFor, screen } from "@testing-library/react";
import { Router as WouterRouter } from "wouter";
import { memoryLocation } from "wouter/memory-location";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

const mocks = vi.hoisted(() => ({
  selectProductBySlug: vi.fn(),
  selectProductAvailability: vi.fn().mockResolvedValue({ data: [] }),
  tryHandleChunkError: vi.fn(() => false),
  apiFetch: vi.fn(),
}));

vi.mock("@/lib/sentry", () => ({
  tryHandleChunkError: mocks.tryHandleChunkError,
}));

vi.mock("@/lib/supabase/client", () => ({
  createClient: () => ({
    auth: {
      getUser: vi.fn().mockResolvedValue({ data: { user: null } }),
      getSession: vi.fn().mockResolvedValue({ data: { session: null } }),
      onAuthStateChange: () => ({ data: { subscription: { unsubscribe: vi.fn() } } }),
    },
  }),
  isSupabaseConfigured: () => false,
}));

vi.mock("@/lib/queries/storefront-reads", () => ({
  selectProductBySlug: mocks.selectProductBySlug,
  selectApprovedComments: vi.fn().mockResolvedValue({ data: [] }),
  selectProductAvailability: mocks.selectProductAvailability,
}));

vi.mock("@/lib/api-client", () => ({
  apiFetch: mocks.apiFetch,
}));

import ProductPage from "@/pages/storefront/ProductPage";
import { CartProvider } from "@/lib/cart/context";
import { SettingsProvider, DEFAULT_SETTINGS, invalidateSettingsCache, isCacheStale } from "@/lib/settings/context";

const h = React.createElement;

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
  mocks.selectProductAvailability.mockResolvedValue({ data: [] });
  Object.defineProperty(window, "matchMedia", {
    writable: true,
    configurable: true,
    value: () => ({
      matches: false,
      media: "",
      onchange: null,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      addListener: vi.fn(),
      removeListener: vi.fn(),
      dispatchEvent: vi.fn(),
    }),
  });
  vi.stubGlobal("IntersectionObserver", class {
    observe() {}
    unobserve() {}
    disconnect() {}
  });
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("Resilience & cache-freshness fixes", () => {
  it("transitions I18nProvider ready=true even when dictionary dynamic import rejects", async () => {
    vi.resetModules();
    vi.doMock("@/lib/i18n/messages/ru/admin", () => {
      throw new Error("Loading chunk ru/admin failed");
    });
    const { I18nProvider, useI18n } = await import("@/lib/i18n/context");

    function Probe() {
      const { ready } = useI18n();
      return h("span", { "data-testid": "i18n-ready" }, String(ready));
    }

    render(h(I18nProvider, { locale: "ru", includeAdmin: true, children: h(Probe) }));
    await waitFor(() => {
      expect(screen.getByTestId("i18n-ready").textContent).toBe("true");
      expect(mocks.tryHandleChunkError).toHaveBeenCalledTimes(1);
    });
    vi.doUnmock("@/lib/i18n/messages/ru/admin");
  });

  it("shows ProductPage not-found state instead of infinite skeleton when selectProductBySlug throws", async () => {
    localStorage.setItem("site_settings", JSON.stringify({ ...DEFAULT_SETTINGS, updated_at: "2026-01-01T00:00:00Z" }));
    localStorage.setItem("site_settings_cached_at", Date.now().toString());
    localStorage.setItem("site_settings_build", "dev");
    mocks.selectProductBySlug.mockRejectedValue(new Error("Network error"));

    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const { hook } = memoryLocation({ path: "/az/products/broken-slug" });
    render(
      h(QueryClientProvider, {
        client: qc,
        children: h(CartProvider, null, h(WouterRouter, {
          hook,
          children: h(SettingsProvider, null, h(ProductPage, { locale: "az", slug: "broken-slug" })),
        })),
      }),
    );

    expect(await screen.findByRole("heading", { level: 1 })).toBeTruthy();
  });

  it("invalidateSettingsCache clears cached timestamp so SettingsProvider revalidates immediately", async () => {
    localStorage.setItem("site_settings", JSON.stringify({ ...DEFAULT_SETTINGS, updated_at: "2026-01-01T00:00:00Z" }));
    localStorage.setItem("site_settings_cached_at", Date.now().toString());
    localStorage.setItem("site_settings_build", "dev");
    expect(isCacheStale()).toBe(false);

    invalidateSettingsCache();
    expect(isCacheStale()).toBe(true);

    mocks.apiFetch.mockResolvedValue(new Response(JSON.stringify(DEFAULT_SETTINGS), { status: 200 }));
    const { hook } = memoryLocation({ path: "/az" });
    render(h(WouterRouter, { hook, children: h(SettingsProvider, null, h("div", null, "App")) }));
    await waitFor(() => {
      expect(mocks.apiFetch).toHaveBeenCalledWith(
        "/site-settings",
        expect.objectContaining({ cache: "no-store" }),
      );
    });
  });

  it("does not flash Out of stock or allow Add to Cart while availability is pending for stock=0 products", async () => {
    localStorage.setItem("site_settings", JSON.stringify({ ...DEFAULT_SETTINGS, updated_at: "2026-01-01T00:00:00Z" }));
    localStorage.setItem("site_settings_cached_at", Date.now().toString());
    localStorage.setItem("site_settings_build", "dev");
    mocks.selectProductBySlug.mockResolvedValue({
      data: {
        id: "prod-0",
        slug: "untracked-item",
        price: 55,
        original_price: null,
        stock: 0,
        is_on_sale: false,
        is_deal_of_day: false,
        brand: null,
        sku: null,
        product_images: [{ id: "img-1", url: "https://cdn.example.com/item.jpg", sort_order: 0 }],
        product_translations: [{ lang_code: "az", title: "İzlənməyən Məhsul", description: "Test" }],
        product_categories: [],
      },
    });
    let resolveAvail!: (v: { data: Array<{ available_quantity: number | null }> }) => void;
    mocks.selectProductAvailability.mockReturnValue(
      new Promise((resolve) => {
        resolveAvail = resolve;
      }),
    );

    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const { hook } = memoryLocation({ path: "/az/products/untracked-item" });
    render(
      h(QueryClientProvider, {
        client: qc,
        children: h(CartProvider, null, h(WouterRouter, {
          hook,
          children: h(SettingsProvider, null, h(ProductPage, { locale: "az", slug: "untracked-item" })),
        })),
      }),
    );

    expect(await screen.findByRole("heading", { name: "İzlənməyən Məhsul" })).toBeTruthy();
    expect(screen.queryByText("Bitib")).toBeNull();
    const cartBtn = screen.getByRole("button", { name: "Səbətə əlavə et" }) as HTMLButtonElement;
    expect(cartBtn.disabled).toBe(true);

    resolveAvail({ data: [{ available_quantity: null }] });
    await waitFor(() => {
      expect(screen.getByText("Stokda var")).toBeTruthy();
      expect(cartBtn.disabled).toBe(false);
    });
  });

  it("applies stock as soon as availability arrives, while specs and related are still loading", async () => {
    localStorage.setItem("site_settings", JSON.stringify({ ...DEFAULT_SETTINGS, updated_at: "2026-01-01T00:00:00Z" }));
    localStorage.setItem("site_settings_cached_at", Date.now().toString());
    localStorage.setItem("site_settings_build", "dev");
    mocks.apiFetch.mockReturnValue(new Promise(() => undefined));
    mocks.selectProductBySlug.mockResolvedValue({
      data: {
        id: "prod-2", slug: "slow-related", price: 55, stock: 0, product_images: [], product_categories: [],
        product_translations: [{ lang_code: "az", title: "Yavaş Məhsul", description: "Test" }],
      },
    });
    mocks.selectProductAvailability.mockResolvedValue({ data: [{ available_quantity: 3 }] });

    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const { hook } = memoryLocation({ path: "/az/products/slow-related" });
    render(
      h(QueryClientProvider, {
        client: qc,
        children: h(CartProvider, null, h(WouterRouter, {
          hook,
          children: h(SettingsProvider, null, h(ProductPage, { locale: "az", slug: "slow-related" })),
        })),
      }),
    );

    expect(await screen.findByRole("heading", { name: "Yavaş Məhsul" })).toBeTruthy();
    await waitFor(() => {
      expect((screen.getByRole("button", { name: "Səbətə əlavə et" }) as HTMLButtonElement).disabled).toBe(false);
    });
  });
});
