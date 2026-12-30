// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import React from "react";
import { render, cleanup, screen, waitFor } from "@testing-library/react";
import { Router as WouterRouter } from "wouter";
import { memoryLocation } from "wouter/memory-location";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

const mocks = vi.hoisted(() => ({
  selectProductBySlug: vi.fn(),
  selectApprovedComments: vi.fn(),
  selectProductAvailability: vi.fn(),
  apiFetch: vi.fn(),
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
  withFromPrice: vi.fn((_c: unknown, list: unknown[]) => Promise.resolve(list)),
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

import ProductPage from "@/pages/storefront/ProductPage";
import { CartProvider } from "@/lib/cart/context";
import { I18nProvider } from "@/lib/i18n/context";
import { SettingsProvider, DEFAULT_SETTINGS } from "@/lib/settings/context";

const h = React.createElement;

const PRODUCT_DATA = {
  id: "66666666-6666-4666-8666-666666666001",
  slug: "qizili-premium-hediyye-qutusu",
  price: 120,
  original_price: null,
  stock: 5,
  is_on_sale: false,
  is_deal_of_day: false,
  brand: "Golden Gifts",
  sku: "GG-001",
  product_images: [{ id: "img-1", url: "https://cdn.example.com/box.jpg", sort_order: 0 }],
  product_translations: [
    { lang_code: "az", title: "Qızılı Premium Hədiyyə Qutusu", description: "AZ desc" },
    { lang_code: "ru", title: "Золотая Премиум Подарочная Коробка", description: "RU desc" },
    { lang_code: "en", title: "Golden Premium Gift Box", description: "EN desc" },
  ],
  product_categories: [],
};

const APPROVED_REVIEW = {
  id: "cccc1111-1111-4111-8111-111111111001",
  content: "Çox gözəl qutudur!",
  rating: 5,
  created_at: "2026-12-20T10:00:00Z",
  users: null,
};

function renderProductPage(locale: string) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const { hook } = memoryLocation({ path: `/${locale}/products/${PRODUCT_DATA.slug}` });
  return render(
    h(QueryClientProvider, {
      client: qc,
      children: h(CartProvider, null, h(WouterRouter, {
        hook,
        children: h(SettingsProvider, null, h(I18nProvider, {
          locale,
          children: h(ProductPage, { locale, slug: PRODUCT_DATA.slug }),
        })),
      })),
    }),
  );
}

describe("ProductPage approved reviews across az/ru/en (#768)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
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
    localStorage.setItem("site_settings", JSON.stringify({ ...DEFAULT_SETTINGS, updated_at: "2026-01-01T00:00:00Z" }));
    localStorage.setItem("site_settings_cached_at", Date.now().toString());
    localStorage.setItem("site_settings_build", "dev");
    mocks.selectProductBySlug.mockResolvedValue({ data: PRODUCT_DATA });
    mocks.selectApprovedComments.mockResolvedValue({ data: [APPROVED_REVIEW] });
    mocks.selectProductAvailability.mockResolvedValue({ data: [{ variant_id: "v1", available_quantity: 5 }] });
    mocks.apiFetch.mockResolvedValue(new Response(JSON.stringify([]), { status: 200 }));
  });

  afterEach(() => {
    cleanup();
  });

  it.each(["az", "ru", "en"] as const)(
    "displays the approved review and 5.0 rating on /%s even before other secondary requests settle",
    async (locale) => {
      // Keep specs, related, and availability pending to verify reviews are not blocked on them.
      mocks.selectProductAvailability.mockReturnValue(new Promise(() => undefined));
      mocks.apiFetch.mockReturnValue(new Promise(() => undefined));

      renderProductPage(locale);

      expect(await screen.findByText(APPROVED_REVIEW.content)).toBeTruthy();
      const reviewsHeading = screen.getByRole("heading", { level: 2, name: /1/ });
      expect(reviewsHeading).toBeTruthy();
      expect(screen.getAllByText("5.0").length).toBeGreaterThanOrEqual(1);
    },
  );

  it("keeps approved reviews consistent when switching locale client-side (az -> ru -> en)", async () => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const { hook } = memoryLocation({ path: "/az/products/qizili-premium-hediyye-qutusu" });
    const wrap = (locale: string) =>
      h(QueryClientProvider, {
        client: qc,
        children: h(CartProvider, null, h(WouterRouter, {
          hook,
          children: h(SettingsProvider, null, h(I18nProvider, {
            locale,
            children: h(ProductPage, { locale, slug: PRODUCT_DATA.slug }),
          })),
        })),
      });

    const { rerender } = render(wrap("az"));
    expect(await screen.findByText(APPROVED_REVIEW.content)).toBeTruthy();

    rerender(wrap("ru"));
    await waitFor(() => {
      expect(screen.getByRole("heading", { level: 1, name: "Золотая Премиум Подарочная Коробка" })).toBeTruthy();
      expect(screen.getByText(APPROVED_REVIEW.content)).toBeTruthy();
    });

    rerender(wrap("en"));
    await waitFor(() => {
      expect(screen.getByRole("heading", { level: 1, name: "Golden Premium Gift Box" })).toBeTruthy();
      expect(screen.getByText(APPROVED_REVIEW.content)).toBeTruthy();
    });
  });
});
