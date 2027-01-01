// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import React from "react";
import { render, cleanup, fireEvent } from "@testing-library/react";

import { fill } from "@/lib/i18n/fill";

vi.mock("@/lib/i18n/context", () => ({
  useI18n: () => ({
    t: (k: string) => (k === "StoreChrome.drawer.switchToLang" ? "Switch to {lang}" : k),
  }),
}));

vi.mock("wouter", () => ({
  Link: ({ href, children, ...rest }: any) => React.createElement("a", { href, ...rest }, children),
  useLocation: () => ["/az", vi.fn()],
}));

import { HeaderBrand } from "@/components/storefront/header/HeaderBrand";
import { LocaleSwitcher } from "@/components/storefront/LocaleSwitcher";
import HeroCarousel from "@/components/storefront/HeroCarousel";

const h = React.createElement;

describe("Storefront homepage & header UX polish", () => {
  afterEach(() => cleanup());

  it("shows storeName next to compact/square logos and hides duplicate text for wide logos", () => {
    const view = render(
      h(HeaderBrand, { locale: "az", storeName: "Golden Gifts", logoUrl: "https://cdn.example.com/square.webp" }),
    );
    const img = view.container.querySelector("img")!;
    Object.defineProperty(img, "naturalWidth", { value: 120, configurable: true });
    Object.defineProperty(img, "naturalHeight", { value: 120, configurable: true });
    fireEvent.load(img);

    expect(view.container.querySelector("[data-store-brand]")?.textContent).toBe("Golden Gifts");
    expect(img.getAttribute("alt")).toBe("");

    Object.defineProperty(img, "naturalWidth", { value: 320, configurable: true });
    Object.defineProperty(img, "naturalHeight", { value: 80, configurable: true });
    fireEvent.load(img);

    expect(view.container.querySelector("[data-store-brand]")).toBeNull();
    expect(img.getAttribute("alt")).toBe("Golden Gifts");
  });

  it("renders LocaleSwitcher compact variant as a toggleable dropdown that closes on Escape", () => {
    const view = render(h(LocaleSwitcher, { currentLocale: "az" }));
    const trigger = view.getByRole("button", { name: "AZ — StoreChrome.drawer.language" });
    expect(trigger.getAttribute("aria-expanded")).toBe("false");
    expect(view.queryByRole("button", { name: "Switch to RU" })).toBeNull();

    fireEvent.click(trigger);
    expect(trigger.getAttribute("aria-expanded")).toBe("true");
    expect(view.getByRole("button", { name: fill("Switch to {lang}", { lang: "AZ" }) }).getAttribute("aria-current")).toBe("true");
    expect(view.getByRole("button", { name: "Switch to RU" })).toBeTruthy();
    expect(view.getByRole("button", { name: "Switch to EN" })).toBeTruthy();

    fireEvent.keyDown(document, { key: "Escape" });
    expect(trigger.getAttribute("aria-expanded")).toBe("false");
    expect(view.queryByRole("button", { name: "Switch to RU" })).toBeNull();
  });

  it("omits redundant numeric slide counter above HeroCarousel title while keeping slide controls", () => {
    const banners = [
      { id: "b1", title: "Banner One", subtitle: "Sub one", cta_text: "Buy", cta_url: "/az/products/one", sort_order: 1 },
      { id: "b2", title: "Banner Two", subtitle: "Sub two", cta_text: "Shop", cta_url: "/az/products/two", sort_order: 2 },
    ];
    const view = render(h(HeroCarousel, { locale: "az", banners }));
    expect(view.container.textContent).not.toContain("1 / 2");
    expect(view.getByRole("heading", { level: 1 }).textContent).toBe("Banner One");
    const slide1 = view.getByRole("button", { name: "Slide 1" });
    const slide2 = view.getByRole("button", { name: "Slide 2" });
    expect(slide1).toBeTruthy();
    expect(slide2).toBeTruthy();
    expect(slide1.className).toContain("min-w-6");
    expect(slide1.className).toContain("h-8");
  });
});
