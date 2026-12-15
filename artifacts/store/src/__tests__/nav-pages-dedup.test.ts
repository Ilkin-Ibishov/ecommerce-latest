// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import React from "react";
import { render, waitFor, cleanup } from "@testing-library/react";

const mocks = vi.hoisted(() => ({
  apiFetch: vi.fn(),
  storeId: "00000000-0000-4000-8000-000000000001",
}));

vi.mock("@/lib/api-client", () => ({
  apiFetch: mocks.apiFetch,
}));

vi.mock("@/lib/store-context", () => ({
  getStoreId: () => mocks.storeId,
}));

vi.mock("@/lib/i18n/context", () => ({
  useI18n: () => ({ t: (k: string) => k }),
}));

vi.mock("framer-motion", () => ({
  useReducedMotion: () => true,
}));

vi.mock("wouter", () => ({
  Link: ({ children, href, ...props }: { children: React.ReactNode; href: string }) =>
    React.createElement("a", { href, ...props }, children),
}));

import { clearNavPagesCache, useNavPages } from "@/lib/queries/useNavPages";
import { useHeaderPages } from "@/components/storefront/header/useHeaderPages";
import { useHomeBanners } from "@/components/storefront/home/useHomeData";
import HeroCarousel from "@/components/storefront/HeroCarousel";

const h = React.createElement;

function DualNavProbe({ locale }: { locale: string }) {
  const headerPages = useHeaderPages(locale);
  const { footerPages } = useNavPages(locale);
  return h(
    "div",
    null,
    h("span", { "data-testid": "hdr" }, headerPages.map((p) => p.slug).join(",")),
    h("span", { "data-testid": "ftr" }, footerPages.map((p) => p.slug).join(",")),
  );
}

describe("useNavPages deduplication & parallel HeroCarousel banners", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    clearNavPagesCache();
    mocks.storeId = "00000000-0000-4000-8000-000000000001";
  });

  afterEach(() => {
    cleanup();
  });

  it("issues a single /pages?locale=az request for header and footer and isolates by storeId", async () => {
    mocks.apiFetch.mockResolvedValue({
      ok: true,
      json: async () => [
        { id: "1", slug: "about", title: "Haqqımızda", show_in_header: true, show_in_footer: false, sort_order: 1 },
        { id: "2", slug: "delivery", title: "Çatdırılma", show_in_header: false, show_in_footer: true, sort_order: 2 },
      ],
    });

    const view = render(h(DualNavProbe, { locale: "az" }));
    await waitFor(() => {
      expect(view.getByTestId("hdr").textContent).toBe("about");
      expect(view.getByTestId("ftr").textContent).toBe("delivery");
    });
    expect(mocks.apiFetch).toHaveBeenCalledTimes(1);
    expect(mocks.apiFetch).toHaveBeenCalledWith("/pages?locale=az");

    // Different store id must not hit store #1's cache.
    mocks.storeId = "00000000-0000-4000-8000-000000000002";
    cleanup();
    const view2 = render(h(DualNavProbe, { locale: "az" }));
    await waitFor(() => {
      expect(view2.getByTestId("hdr").textContent).toBe("about");
    });
    expect(mocks.apiFetch).toHaveBeenCalledTimes(2);
  });

  it("evicts failed /pages fetches so a later consumer can retry", async () => {
    mocks.apiFetch
      .mockRejectedValueOnce(new Error("network"))
      .mockResolvedValueOnce({
        ok: true,
        json: async () => [
          { id: "1", slug: "terms", title: "Şərtlər", show_in_header: false, show_in_footer: true, sort_order: 1 },
        ],
      });

    render(h(DualNavProbe, { locale: "az" }));
    await waitFor(() => expect(mocks.apiFetch).toHaveBeenCalledTimes(1));

    cleanup();
    const view2 = render(h(DualNavProbe, { locale: "az" }));
    await waitFor(() => {
      expect(view2.getByTestId("ftr").textContent).toBe("terms");
    });
    expect(mocks.apiFetch).toHaveBeenCalledTimes(2);
  });

  it("skips HeroCarousel's own /banners fetch when banners prop is supplied", async () => {
    mocks.apiFetch.mockResolvedValue({
      ok: true,
      json: async () => [{ id: "b1", title: "Banner 1", sort_order: 1 }],
    });

    function BannerProbe() {
      const banners = useHomeBanners();
      return h(HeroCarousel, { locale: "az", banners });
    }

    const view = render(h(BannerProbe));
    await waitFor(() => {
      expect(view.getByText("Banner 1")).toBeTruthy();
    });
    expect(mocks.apiFetch).toHaveBeenCalledTimes(1);
    expect(mocks.apiFetch).toHaveBeenCalledWith("/banners");
  });
});
