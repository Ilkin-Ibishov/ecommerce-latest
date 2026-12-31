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

vi.mock("wouter");

import { HeaderBrand } from "@/components/storefront/header/HeaderBrand";
import StorefrontFooter from "@/components/storefront/Footer";
import HomePage from "@/pages/storefront/HomePage";
import { TodayTiles } from "@/pages/admin/dashboard/TodayTiles";
import { TodayQueue } from "@/pages/admin/dashboard/TodayQueue";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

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

  it("reserves fixed tile and queue dimensions during loading and places TodayTiles below TodayQueue and OnboardingChecklist below both", () => {
    const tiles = render(
      h(TodayTiles, { today: null, yesterday: null, loading: true, failed: false, lowStockCount: 0 }),
    );
    expect(tiles.container.textContent).toBe("");
    const tileEls = [...tiles.container.querySelectorAll('[aria-hidden="true"] > div')];
    expect(tileEls).toHaveLength(3);
    for (const el of tileEls) {
      // Phone floor and the 640 px+ floor; the loaded tiles share the same classes (TodayTiles TILE).
      expect(el.className).toContain("min-h-[104px]");
      expect(el.className).toContain("sm:min-h-[116px]");
    }

    const queue = render(h(TodayQueue, { items: [], loading: true, signalsFailed: false }));
    const queueBox = queue.container.querySelector(".border-t.border-border");
    expect(queueBox?.className).toContain("min-h-[216px]");

    const dashboardSrc = readFileSync(
      resolve(__dirname, "../pages/admin/DashboardPage.tsx"),
      "utf8",
    );
    const tilesPos = dashboardSrc.indexOf("<TodayTiles");
    const queuePos = dashboardSrc.indexOf("<TodayQueue");
    const attentionPos = dashboardSrc.indexOf("<AttentionList");
    const checklistPos = dashboardSrc.indexOf("<OnboardingChecklist");
    // Owner, 31 Dec: "Sizi gözləyir" comes before today's numbers.
    expect(queuePos).toBeGreaterThan(-1);
    expect(tilesPos).toBeGreaterThan(queuePos);
    expect(attentionPos).toBeGreaterThan(tilesPos);
    expect(checklistPos).toBeGreaterThan(tilesPos);
  });
});
