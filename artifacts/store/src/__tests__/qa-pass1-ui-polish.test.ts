// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import React from "react";
import { render, cleanup, waitFor, screen } from "@testing-library/react";
import { Router as WouterRouter } from "wouter";
import { memoryLocation } from "wouter/memory-location";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

vi.mock("@/lib/api-client", () => ({
  apiFetch: vi.fn().mockResolvedValue({ ok: false, status: 500 }),
  apiUrl: (p: string) => p,
}));

vi.mock("@/lib/queries/useNavPages", () => ({
  useNavPages: () => ({ headerPages: [], footerPages: [] }),
}));

vi.mock("@/components/StoreHostGate", () => ({
  StoreHostGate: ({ children }: { children: React.ReactNode }) => children,
}));

vi.mock("@/components/PostHogPageview", () => ({
  PostHogPageview: () => null,
}));

vi.mock("@/lib/auth/storefront-auth", () => ({
  StorefrontAuthProvider: ({ children }: { children: React.ReactNode }) => children,
  useStorefrontAuth: () => ({ user: null, loading: false }),
}));

vi.mock("@/lib/cart/context", () => ({
  CartProvider: ({ children }: { children: React.ReactNode }) => children,
  useCart: () => ({
    items: [],
    totalItems: 0,
    totalPrice: 0,
    loadError: null,
    removedOnLoadCount: 0,
    clearRemovedOnLoad: vi.fn(),
  }),
}));

vi.mock("@/components/storefront/Header", () => ({
  default: () => null,
}));

vi.mock("@/pages/storefront/HomePage", () => ({
  default: () => null,
}));

vi.mock("@/pages/storefront/PoliciesPage", () => ({
  DeliveryPage: () => null,
  ReturnsPage: () => null,
  TermsPage: () => null,
}));

const h = React.createElement;

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
});

afterEach(() => {
  cleanup();
});

describe("QA Pass 1 UI polish (#762)", () => {
  it("trims trailing whitespace from store_name in StorefrontFooter copyright line", async () => {
    const { DEFAULT_SETTINGS, SettingsProvider } = await import("@/lib/settings/context");
    const { I18nProvider } = await import("@/lib/i18n/context");
    const { default: StorefrontFooter } = await import("@/components/storefront/Footer");

    localStorage.setItem(
      "site_settings",
      JSON.stringify({
        ...DEFAULT_SETTINGS,
        store_name: { az: "Store ", ru: "Store ", en: "Store " },
        updated_at: "2026-01-01T00:00:00Z",
      }),
    );
    localStorage.setItem("site_settings_cached_at", Date.now().toString());
    localStorage.setItem("site_settings_build", "dev");

    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const { hook } = memoryLocation({ path: "/az" });
    render(
      h(QueryClientProvider, {
        client: qc,
        children: h(WouterRouter, {
          hook,
          children: h(SettingsProvider, null, h(I18nProvider, {
            locale: "az",
            children: h(StorefrontFooter, { locale: "az" }),
          })),
        }),
      }),
    );

    const year = new Date().getFullYear();
    const copy = screen.getByText(new RegExp(`© ${year} Store\\.`));
    expect(copy.textContent).not.toContain("Store .");
  });

  it("gates StorefrontLayout on i18n readiness so direct /ru load never flashes Azerbaijani copy", async () => {
    vi.resetModules();
    let resolveRu!: (mod: { default: Record<string, unknown> }) => void;
    const ruPromise = new Promise<{ default: Record<string, unknown> }>((res) => {
      resolveRu = res;
    });
    vi.doMock("@/lib/i18n/messages/ru/storefront", () => ruPromise);

    const { StorefrontLayout } = await import("@/App");
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const { hook } = memoryLocation({ path: "/ru" });

    const { container } = render(
      h(QueryClientProvider, {
        client: qc,
        children: h(WouterRouter, {
          hook,
          children: h(StorefrontLayout, {
            locale: "ru",
            children: h("div", null, "ru-child"),
          }),
        }),
      }),
    );

    // Before ru/storefront resolves, AZ fallback text must NOT flash
    expect(container.textContent).not.toContain("Bütün hüquqlar qorunur.");
    expect(container.querySelector('[aria-busy="true"]')).toBeTruthy();

    const actualRu = await vi.importActual<{ default: Record<string, unknown> }>("@/lib/i18n/messages/ru/storefront");
    resolveRu(actualRu);

    await waitFor(() => {
      expect(container.textContent).toContain("Все права защищены.");
    });
    expect(container.textContent).not.toContain("Bütün hüquqlar qorunur.");
    vi.doUnmock("@/lib/i18n/messages/ru/storefront");
  });
});
