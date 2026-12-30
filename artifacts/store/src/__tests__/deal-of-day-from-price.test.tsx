// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import React from "react";
import { render, screen, cleanup } from "@testing-library/react";

vi.mock("wouter", () => ({
  Link: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) =>
    React.createElement("a", { href, ...rest }, children),
}));
vi.mock("@/lib/i18n/context", () => ({
  useI18n: () => ({ t: (k: string) => k, locale: "az" }),
}));

import { DealOfDayCard } from "@/components/storefront/home/DealOfDayCard";

afterEach(() => cleanup());

describe("DealOfDayCard from price (#785 US-4)", () => {
  it("shows the from-price and no strikethrough when the variants' prices differ", () => {
    render(<DealOfDayCard deal={{ slug: "teddy", price: 40, original_price: 50, fromPrice: 25 }} locale="az" />);
    expect(screen.getByText("ProductCard.priceFrom")).toBeTruthy();
    expect(screen.queryByText("50.00 AZN")).toBeNull();
  });

  it("loads the image lazily through the image proxy", () => {
    const { container } = render(
      <DealOfDayCard deal={{ slug: "teddy", price: 40, product_images: [{ url: "https://cdn.example.com/a.jpg" }] }} locale="az" />,
    );
    const img = container.querySelector("img");
    expect(img?.getAttribute("src")).toContain("https://wsrv.nl/");
    expect(img?.getAttribute("src")).toContain("w=800");
    expect(img?.getAttribute("loading")).toBe("lazy");
  });

  it("shows the plain price and the sale for a single-price deal", () => {
    render(<DealOfDayCard deal={{ slug: "teddy", price: 40, original_price: 50 }} locale="az" />);
    expect(screen.getByText("40.00 AZN")).toBeTruthy();
    expect(screen.getByText("50.00 AZN")).toBeTruthy();
  });
});
