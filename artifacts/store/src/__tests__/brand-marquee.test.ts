// @vitest-environment jsdom
import { describe, it, expect, afterEach } from "vitest";
import React from "react";
import { render, cleanup, fireEvent, screen } from "@testing-library/react";
import { Router as WouterRouter } from "wouter";
import { memoryLocation } from "wouter/memory-location";
import { I18nProvider } from "@/lib/i18n/context";
import { BrandStrip, type BrandEntry } from "@/components/storefront/home/BrandStrip";

afterEach(cleanup);

function makeBrands(count: number): BrandEntry[] {
  return Array.from({ length: count }, (_, i) => ({
    id: `b-${i + 1}`,
    name: i === 0 ? "A & B" : `Brand ${i + 1}`,
    logo_url: `https://example.com/logo-${i + 1}.png`,
    sort_order: i,
  }));
}

function renderStrip(brands: BrandEntry[], locale = "az") {
  const { hook } = memoryLocation({ path: `/${locale}` });
  return render(
    React.createElement(WouterRouter, { hook, children: React.createElement(I18nProvider, { locale, children: React.createElement(BrandStrip, { brands, locale }) }) }),
  );
}

describe("BrandStrip", () => {
  it("renders nothing when brands list is empty", () => {
    const { container } = renderStrip([]);
    expect(container.firstChild).toBeNull();
  });

  it("renders centered links without duplicating when fewer than 5 brands", () => {
    renderStrip(makeBrands(3), "en");
    const links = screen.getAllByRole("link");
    expect(links).toHaveLength(3);
    expect(links[0].getAttribute("href")).toBe("/en/products?brand=A%20%26%20B");
    const img = screen.getByAltText("A & B");
    const src = new URL(img.getAttribute("src") ?? "");
    expect(src.host).toBe("wsrv.nl");
    expect(src.searchParams.get("url")).toBe("https://example.com/logo-1.png");
    expect(img.getAttribute("loading")).toBe("lazy");
  });

  it("doubles items into a marquee and hides duplicates from assistive tech when >= 5 brands", () => {
    const { container } = renderStrip(makeBrands(5), "az");
    const allLinks = container.querySelectorAll("a");
    expect(allLinks).toHaveLength(10);
    expect(allLinks[5].getAttribute("aria-hidden")).toBe("true");
    expect(allLinks[5].getAttribute("tabindex")).toBe("-1");
  });

  it("hides the parent link when a brand logo fails to load", () => {
    renderStrip(makeBrands(2));
    const img = screen.getByAltText("A & B");
    const link = img.closest("a") as HTMLAnchorElement;
    fireEvent.error(img);
    expect(img.getAttribute("src")).toBe("https://example.com/logo-1.png");
    expect(link.style.display).toBe("");
    fireEvent.error(img);
    expect(link.style.display).toBe("none");
  });
});
