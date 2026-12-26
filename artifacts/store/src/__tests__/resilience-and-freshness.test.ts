// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import React from "react";
import { render, cleanup, waitFor, screen } from "@testing-library/react";
import { Router as WouterRouter } from "wouter";
import { memoryLocation } from "wouter/memory-location";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

const mocks = vi.hoisted(() => ({
  selectProductBySlug: vi.fn(),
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
  selectProductAvailability: vi.fn().mockResolvedValue({ data: [] }),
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
});

afterEach(() => {
  cleanup();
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
    });
    expect(mocks.tryHandleChunkError).toHaveBeenCalledTimes(1);
    vi.doUnmock("@/lib/i18n/messages/ru/admin");
  });

  it("shows ProductPage not-found state instead of infinite skeleton when selectProductBySlug throws", async () => {
    localStorage.setItem("site_settings", JSON.stringify({ ...DEFAULT_SETTINGS, updated_at: "2026-01-01T00:00:00Z" }));
    localStorage.setItem("site_settings_cached_at", Date.now().toString());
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
    expect(isCacheStale()).toBe(false);

    invalidateSettingsCache();
    expect(isCacheStale()).toBe(true);

    mocks.apiFetch.mockResolvedValue(new Response(JSON.stringify(DEFAULT_SETTINGS), { status: 200 }));
    const { hook } = memoryLocation({ path: "/az" });
    render(h(WouterRouter, { hook, children: h(SettingsProvider, null, h("div", null, "App")) }));
    await waitFor(() => {
      expect(mocks.apiFetch).toHaveBeenCalledWith("/site-settings", expect.any(Object));
    });
  });
});
