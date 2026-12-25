// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import React from "react";
import { render, screen, fireEvent, cleanup } from "@testing-library/react";

vi.mock("@/lib/i18n/context", () => ({ useI18n: () => ({ t: (k: string) => k, locale: "az" }) }));
vi.mock("wouter", () => ({
  Link: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => React.createElement("a", { href, ...rest }, children),
}));

import ProductGallery from "@/components/storefront/ProductGallery";
import { StorefrontBreadcrumb } from "@/components/storefront/StorefrontBreadcrumb";

afterEach(() => cleanup());

const loadAs = (img: HTMLImageElement, w: number, h: number) => {
  Object.defineProperty(img, "naturalWidth", { value: w, configurable: true });
  Object.defineProperty(img, "naturalHeight", { value: h, configurable: true });
  fireEvent.load(img);
};

describe("Product gallery frame below desktop", () => {
  const images = [{ id: "a", url: "https://x.test/a.jpg", sort_order: 0 }, { id: "b", url: "https://x.test/b.jpg", sort_order: 1 }];

  it("starts square, then takes the first photo's shape within 4:5 to 4:3", () => {
    const { container } = render(<ProductGallery images={images} title="Watch" />);
    const track = container.querySelector<HTMLElement>("[style]")!;
    expect(track.style.getPropertyValue("--gallery-ratio")).toBe("1");
    const [first, second] = container.querySelectorAll("img");
    loadAs(second, 400, 1200);
    expect(track.style.getPropertyValue("--gallery-ratio")).toBe("1");
    loadAs(first, 1500, 1000);
    expect(Number(track.style.getPropertyValue("--gallery-ratio"))).toBeCloseTo(4 / 3);
    loadAs(first, 400, 1200);
    expect(Number(track.style.getPropertyValue("--gallery-ratio"))).toBeCloseTo(4 / 5);
  });
});

describe("Product page breadcrumb on phones", () => {
  it("adds one back link to the nearest parent and keeps the full trail for wider screens", () => {
    render(<StorefrontBreadcrumb segments={[{ label: "Saatlar", href: "/az/categories/saat" }]} currentLabel="Saat" compact />);
    const nav = screen.getByRole("navigation");
    const links = Array.from(nav.querySelectorAll("a"));
    expect(links[0].getAttribute("href")).toBe("/az/categories/saat");
    expect(links[0].className).toContain("md:hidden");
    expect(nav.querySelector("ol")?.className).toContain("hidden md:flex");
  });

  it("goes back home when the product has no category, and stays a plain trail without compact", () => {
    render(<StorefrontBreadcrumb segments={[]} currentLabel="Saat" compact />);
    expect(screen.getByRole("navigation").querySelector("a")?.getAttribute("href")).toBe("/az");
    cleanup();
    render(<StorefrontBreadcrumb segments={[]} currentLabel="Saat" />);
    expect(screen.getByRole("navigation").querySelector("ol")?.className).not.toContain("md:flex");
  });
});
