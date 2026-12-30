// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import React from "react";
import { render, cleanup, act, waitFor, screen } from "@testing-library/react";
import { Router as WouterRouter } from "wouter";
import { memoryLocation } from "wouter/memory-location";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

const mocks = vi.hoisted(() => ({
  selectProductBySlug: vi.fn(),
  selectApprovedComments: vi.fn(),
  selectProductAvailability: vi.fn(),
  apiFetch: vi.fn(),
  fetchMock: vi.fn(),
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
  selectApprovedComments: mocks.selectApprovedComments,
  selectProductAvailability: mocks.selectProductAvailability,
}));

vi.mock("@/lib/queries/categories", () => ({
  getCategoriesTree: vi.fn().mockResolvedValue([]),
}));

vi.mock("@/lib/api-client", () => ({
  apiFetch: mocks.apiFetch,
}));

vi.mock("@/lib/posthog", () => ({
  captureEvent: vi.fn(),
}));

vi.mock("@/components/storefront/RecentlyViewed", () => ({
  default: () => null,
  trackView: vi.fn(),
}));

vi.mock("@/components/storefront/home/useHomeData", () => ({
  useHomeData: () => ({ featured: [], onSale: [], dealOfDay: null, categories: [], loading: true }),
  useBrandBanner: () => ({ brands: [], bannerEnabled: false, brandsLoaded: true }),
  useHomeBanners: () => [],
}));

import HomePage from "@/pages/storefront/HomePage";
import ProductPage from "@/pages/storefront/ProductPage";
import { CartProvider } from "@/lib/cart/context";
import { SettingsProvider, DEFAULT_SETTINGS } from "@/lib/settings/context";
import { HeaderBrand } from "@/components/storefront/header/HeaderBrand";
import { BrandMark } from "@/pages/admin/admin-layout/BrandMark";

const h = React.createElement;

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
  vi.stubGlobal("fetch", mocks.fetchMock);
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

describe("Storefront & settings performance optimizations", () => {
  it("renders HeroCarousel immediately on HomePage while below-hero data is still loading", () => {
    localStorage.setItem("site_settings", JSON.stringify({ ...DEFAULT_SETTINGS, updated_at: "2026-01-01T00:00:00Z" }));
    localStorage.setItem("site_settings_cached_at", Date.now().toString());
    localStorage.setItem("site_settings_build", "dev");
    const { hook } = memoryLocation({ path: "/az" });
    const { container } = render(
      h(WouterRouter, { hook, children: h(SettingsProvider, null, h(HomePage, { locale: "az" })) }),
    );
    expect(container.querySelector("section[data-hero]")).toBeTruthy();
    expect(container.querySelector('[aria-busy="true"]')).toBeTruthy();
  });

  it("unblocks ProductPage render as soon as selectProductBySlug resolves, before secondary reads settle, with fetchPriority=high", async () => {
    localStorage.setItem("site_settings", JSON.stringify({ ...DEFAULT_SETTINGS, updated_at: "2026-01-01T00:00:00Z" }));
    localStorage.setItem("site_settings_cached_at", Date.now().toString());
    localStorage.setItem("site_settings_build", "dev");
    mocks.selectProductBySlug.mockResolvedValue({
      data: {
        id: "prod-1",
        slug: "gold-watch",
        price: 120,
        original_price: null,
        stock: 5,
        is_on_sale: false,
        is_deal_of_day: false,
        brand: "Satio",
        sku: "GW-1",
        product_images: [{ id: "img-1", url: "https://cdn.example.com/watch.jpg", sort_order: 0 }],
        product_translations: [{ lang_code: "az", title: "Qızılı Qol Saatı", description: "Klassik saat" }],
        product_categories: [],
      },
    });
    // Secondary queries intentionally stay pending
    mocks.selectApprovedComments.mockReturnValue(new Promise(() => undefined));
    mocks.selectProductAvailability.mockReturnValue(new Promise(() => undefined));
    mocks.apiFetch.mockReturnValue(new Promise(() => undefined));

    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const { hook } = memoryLocation({ path: "/az/products/gold-watch" });
    const { container } = render(
      h(QueryClientProvider, {
        client: qc,
        children: h(CartProvider, null, h(WouterRouter, {
          hook,
          children: h(SettingsProvider, null, h(ProductPage, { locale: "az", slug: "gold-watch" })),
        })),
      }),
    );

    expect(await screen.findByRole("heading", { name: "Qızılı Qol Saatı" })).toBeTruthy();
    const heroImg = container.querySelector("section img");
    expect(heroImg?.getAttribute("fetchpriority")).toBe("high");
  });

  it("skips refetching /site-settings on route navigation when cached settings are fresh", async () => {
    localStorage.setItem("site_settings", JSON.stringify({ ...DEFAULT_SETTINGS, updated_at: "2026-01-01T00:00:00Z" }));
    localStorage.setItem("site_settings_cached_at", Date.now().toString());
    localStorage.setItem("site_settings_build", "dev");
    mocks.apiFetch.mockResolvedValue(new Response(JSON.stringify(DEFAULT_SETTINGS), { status: 200 }));

    const loc = memoryLocation({ path: "/az", record: true });
    render(
      h(WouterRouter, {
        hook: loc.hook,
        children: h(SettingsProvider, null, h("div", null, "App")),
      }),
    );

    act(() => loc.navigate("/az/products"));
    act(() => loc.navigate("/az/categories"));
    await waitFor(() => {
      expect(mocks.apiFetch).not.toHaveBeenCalled();
    });
  });

  it("proxies raster store logos at 128px while leaving SVG logos untouched", () => {
    const { hook } = memoryLocation({ path: "/az" });
    const raster = render(
      h(WouterRouter, {
        hook,
        children: h(HeaderBrand, { locale: "az", storeName: "Shop", logoUrl: "https://cdn.example.com/logo.png" }),
      }),
    );
    expect(raster.container.querySelector("img")?.getAttribute("src")).toContain("https://wsrv.nl/");
    expect(raster.container.querySelector("img")?.getAttribute("src")).toContain("w=128");
    cleanup();

    const svg = render(
      h(WouterRouter, {
        hook,
        children: h(HeaderBrand, { locale: "az", storeName: "Shop", logoUrl: "https://cdn.example.com/logo.svg" }),
      }),
    );
    expect(svg.container.querySelector("img")?.getAttribute("src")).toBe("https://cdn.example.com/logo.svg");
    cleanup();

    const adminMark = render(h(BrandMark, { name: "Shop", logoUrl: "https://cdn.example.com/logo.png" }));
    expect(adminMark.container.querySelector("img")?.getAttribute("src")).toContain("https://wsrv.nl/");
  });
});
