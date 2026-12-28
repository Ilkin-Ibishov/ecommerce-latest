// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import React from "react";
import { render, fireEvent, screen, cleanup } from "@testing-library/react";

const mocks = vi.hoisted(() => ({
  setLocation: vi.fn(),
  addItem: vi.fn(() => true),
}));

vi.mock("wouter", () => ({
  useLocation: () => ["/", mocks.setLocation],
  Link: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) =>
    React.createElement("a", { href, ...rest }, children),
}));
vi.mock("@/lib/cart/context", () => ({
  useCart: () => ({ addItem: mocks.addItem }),
}));
vi.mock("@/lib/i18n/context", () => ({
  useI18n: () => ({ t: (k: string) => k, locale: "az" }),
}));
vi.mock("@/hooks/use-toast", () => ({
  toastCartAdd: vi.fn(),
}));
vi.mock("@/components/storefront/QuickViewModal", () => ({
  QuickViewModal: () => null,
}));

import ProductCard from "@/components/storefront/ProductCard";

const baseProps = {
  slug: "teddy-bear",
  title: "Teddy Bear",
  price: 25,
  image: null,
  locale: "az",
  productId: "p-teddy",
  stock: 5,
  availableStock: 5,
};

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("ProductCard add button for multi-variant products", () => {
  it("labels the button chooseOptions (name and aria-label) when the product has more than one variant", () => {
    render(<ProductCard {...baseProps} variantCount={3} />);
    const button = screen.getByRole("button", { name: "ProductCard.chooseOptions" });
    expect(button.getAttribute("aria-label")).toBe("ProductCard.chooseOptions");
    expect(screen.queryByRole("button", { name: "ProductCard.addToCart" })).toBeNull();
  });

  it("clicking the chooseOptions button opens the product page and does not add to cart", () => {
    render(<ProductCard {...baseProps} variantCount={2} />);
    fireEvent.click(screen.getByRole("button", { name: "ProductCard.chooseOptions" }));
    expect(mocks.setLocation).toHaveBeenCalledWith("/az/products/teddy-bear");
    expect(mocks.addItem).not.toHaveBeenCalled();
  });

  it("keeps the addToCart label for a single-variant product", () => {
    render(<ProductCard {...baseProps} variantCount={1} />);
    expect(screen.getByRole("button", { name: "ProductCard.addToCart" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "ProductCard.chooseOptions" })).toBeNull();
  });
});

describe("ProductCard from price", () => {
  it("shows the translated from-price instead of the plain price when fromPrice is set", () => {
    render(<ProductCard {...baseProps} variantCount={2} fromPrice={12.5} />);
    expect(screen.getByText("ProductCard.priceFrom")).toBeTruthy();
    expect(screen.queryByText("25.00 AZN")).toBeNull();
  });

  it("shows the plain price without fromPrice", () => {
    render(<ProductCard {...baseProps} variantCount={2} />);
    expect(screen.getByText("25.00 AZN")).toBeTruthy();
    expect(screen.queryByText("ProductCard.priceFrom")).toBeNull();
  });

  it("hides the default variant's sale figures next to a from-price (money review #785)", () => {
    render(<ProductCard {...baseProps} price={40} originalPrice={50} isOnSale variantCount={2} fromPrice={25} />);
    expect(screen.getByText("ProductCard.priceFrom")).toBeTruthy();
    expect(screen.queryByText("50.00 AZN")).toBeNull();
    expect(screen.queryByText(/−20%/)).toBeNull();
  });

  it("keeps the sale figures for a single-price product", () => {
    render(<ProductCard {...baseProps} price={40} originalPrice={50} isOnSale variantCount={1} />);
    expect(screen.getByText("50.00 AZN")).toBeTruthy();
  });
});

