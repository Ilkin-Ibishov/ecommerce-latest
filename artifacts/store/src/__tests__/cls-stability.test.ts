// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import React from "react";
import { render, cleanup } from "@testing-library/react";

vi.mock("@/lib/i18n/context", () => ({
  useI18n: () => ({ t: (k: string) => k }),
}));

vi.mock("@/lib/settings/context", () => ({
  useSettings: () => ({
    settings: {
      logo_url: "https://cdn.example.com/logo.webp",
      contact: { phone: "", email: "", address: "", social_links: {} },
    },
    getStoreName: () => "Demo Shop",
    getWorkingHours: () => "",
    getFooterText: () => "",
  }),
}));

vi.mock("@/lib/queries/useNavPages", () => ({
  useNavPages: () => ({ headerPages: [], footerPages: [] }),
}));

vi.mock("@/lib/supabase/client", () => ({
  isSupabaseConfigured: () => false,
}));

vi.mock("@/components/storefront/home/useHomeData", () => ({
  useHomeData: () => ({ featured: [], onSale: [], dealOfDay: null, categories: [], loading: true }),
  useBrandBanner: () => ({ brands: [], bannerEnabled: false, brandsLoaded: true }),
  useHomeBanners: () => [],
}));

vi.mock("wouter", () => ({
  Link: ({ children, href, ...props }: { children: React.ReactNode; href: string }) =>
    React.createElement("a", { href, ...props }, children),
}));

import { HeaderBrand } from "@/components/storefront/header/HeaderBrand";
import StorefrontFooter from "@/components/storefront/Footer";
import HomePage from "@/pages/storefront/HomePage";

const h = React.createElement;

describe("CLS stability attributes and placeholders", () => {
  afterEach(() => cleanup());

  it("sets explicit width and height on HeaderBrand and StorefrontFooter logo images", () => {
    const hdr = render(h(HeaderBrand, { locale: "az", storeName: "Demo", logoUrl: "https://cdn.example.com/logo.webp" }));
    const hdrImg = hdr.container.querySelector("img");
    expect(hdrImg?.getAttribute("width")).toBe("160");
    expect(hdrImg?.getAttribute("height")).toBe("40");

    const ftr = render(h(StorefrontFooter, { locale: "az" }));
    const ftrImg = ftr.container.querySelector("img");
    expect(ftrImg?.getAttribute("width")).toBe("160");
    expect(ftrImg?.getAttribute("height")).toBe("40");
  });

  it("reserves 100dvh during HomePage initial silent load so the footer stays below the fold", () => {
    const view = render(h(HomePage, { locale: "az" }));
    const placeholder = view.container.querySelector('[aria-busy="true"]');
    expect(placeholder?.className).toContain("min-h-[100dvh]");
  });
});
