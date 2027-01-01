// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import React from "react";
import { render, screen, cleanup } from "@testing-library/react";
import azCatalog from "@/lib/i18n/messages/az/catalog";
import azStoreBrowse from "@/lib/i18n/messages/az/store-browse";

const mocks = vi.hoisted(() => ({
  phone: "+994 50 123 45 67" as string | null | undefined,
}));

function lookupAz(key: string): string {
  const parts = key.split(".");
  if (parts[0] === "ProductDetail") {
    return (azCatalog.ProductDetail as Record<string, string>)[parts[1]] ?? key;
  }
  if (parts[0] === "StoreBrowse" && parts[1] === "product") {
    return (azStoreBrowse.StoreBrowse.product as Record<string, string>)[parts[2]] ?? key;
  }
  return key;
}

vi.mock("wouter", () => ({
  useSearch: () => "",
  Link: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) =>
    React.createElement("a", { href, ...rest }, children),
}));
vi.mock("@tanstack/react-query", () => ({
  useQuery: () => ({ data: null }),
}));
vi.mock("@/lib/cart/context", () => ({
  useCart: () => ({
    addItem: vi.fn(() => true),
    updateQty: vi.fn(),
    getItemQty: vi.fn(() => 0),
  }),
}));
vi.mock("@/lib/auth/storefront-auth", () => ({
  useStorefrontAuth: () => ({ user: null }),
}));
vi.mock("@/lib/i18n/context", () => ({
  useI18n: () => ({ t: lookupAz, locale: "az" }),
}));
vi.mock("@/lib/settings/context", () => ({
  useSettings: () => ({ settings: { contact: { phone: mocks.phone } } }),
}));
vi.mock("@/hooks/use-toast", () => ({
  toastCartAdd: vi.fn(),
}));
vi.mock("@/components/storefront/ProductGallery", () => ({
  default: () => React.createElement("div", { "data-testid": "gallery" }),
}));
vi.mock("@/components/storefront/product-detail/ProductReviews", () => ({
  ProductReviews: () => null,
}));
vi.mock("@/components/storefront/RecentlyViewed", () => ({
  default: () => null,
}));
vi.mock("@/components/storefront/ProductGrid", () => ({
  ProductGrid: () => null,
}));
vi.mock("@/components/storefront/StickyAddToCartBar", () => ({
  StickyAddToCartBar: () => null,
}));
vi.mock("@/components/storefront/SizeGuideOverlay", () => ({
  SizeGuideOverlay: () => null,
}));
vi.mock("@/components/auth/LoginModal", () => ({
  LoginModal: () => null,
}));
vi.mock("@/components/storefront/WishlistButton", () => ({
  WishlistButton: () => null,
}));
vi.mock("@/components/storefront/product-detail/InfoRows", () => ({
  InfoRows: () => null,
}));
vi.mock("@/components/storefront/product-detail/PriceRoll", () => ({
  PriceRoll: ({ value }: { value: number }) =>
    React.createElement("span", { "data-testid": "price" }, String(value)),
}));

import ProductDetail from "@/components/storefront/ProductDetail";

const SOLD_OUT_PRODUCT = {
  id: "p-sold-out",
  slug: "classic-watch",
  price: 120,
  stock: 0,
  available_quantity: 0,
};

function renderPdp(product: Record<string, unknown> = SOLD_OUT_PRODUCT) {
  return render(
    <ProductDetail
      product={product}
      images={[]}
      translation={{ title: "Klassik Saat", description: null }}
      comments={[]}
      locale="az"
      availabilityPending={false}
    />,
  );
}

beforeEach(() => {
  mocks.phone = "+994 50 123 45 67";
  Object.defineProperty(window, "matchMedia", {
    writable: true,
    value: vi.fn().mockImplementation((query: string) => ({
      matches: false,
      media: query,
      onchange: null,
      addListener: vi.fn(),
      removeListener: vi.fn(),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      dispatchEvent: vi.fn(),
    })),
  });
});

afterEach(() => cleanup());

describe("ProductDetail sold-out state (#766, §10)", () => {
  it("renders 'Bitib' badge and WhatsApp contact button with product context when store WhatsApp is configured", () => {
    const { container } = renderPdp();

    expect(screen.getByText("Bitib")).toBeTruthy();
    expect(screen.getByText("Bu məhsul hazırda bitib")).toBeTruthy();

    const waLink = screen.getByRole("link", { name: "WhatsApp ilə yazın" }) as HTMLAnchorElement;
    expect(waLink).toBeTruthy();
    expect(waLink.getAttribute("href")).toContain("https://wa.me/994501234567?text=");
    expect(decodeURIComponent(waLink.getAttribute("href") ?? "")).toContain("Klassik Saat");
    expect(waLink.getAttribute("target")).toBe("_blank");
    expect(waLink.getAttribute("rel")).toContain("noopener");

    // No back-in-stock subscription form
    expect(container.querySelector("form")).toBeNull();
    expect(container.querySelector("input[type='email']")).toBeNull();
  });

  it("does not crash or render a broken WhatsApp link when WhatsApp number is not configured", () => {
    mocks.phone = "";
    const { container } = renderPdp();

    expect(screen.getByText("Bitib")).toBeTruthy();
    expect(screen.queryByRole("link", { name: "WhatsApp ilə yazın" })).toBeNull();
    expect(container.querySelector("form")).toBeNull();

    cleanup();
    mocks.phone = null;
    renderPdp();
    expect(screen.getByText("Bitib")).toBeTruthy();
    expect(screen.queryByRole("link", { name: "WhatsApp ilə yazın" })).toBeNull();
  });

  it("hides 'Bitib' badge and WhatsApp contact button when product is in stock", () => {
    renderPdp({ ...SOLD_OUT_PRODUCT, stock: 3, available_quantity: 3 });

    expect(screen.queryByText("Bitib")).toBeNull();
    expect(screen.queryByRole("link", { name: "WhatsApp ilə yazın" })).toBeNull();
  });
});
