// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import React from "react";
import { render, fireEvent, screen, cleanup } from "@testing-library/react";

const mocks = vi.hoisted(() => ({
  search: "",
  addItem: vi.fn(() => true),
  updateQty: vi.fn(),
  getItemQty: vi.fn(() => 0),
  galleryBadge: null as React.ReactNode,
}));

vi.mock("wouter", () => ({
  useSearch: () => mocks.search,
  Link: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) =>
    React.createElement("a", { href, ...rest }, children),
}));
vi.mock("@tanstack/react-query", () => ({
  useQuery: () => ({ data: null }),
}));
vi.mock("@/lib/cart/context", () => ({
  useCart: () => ({
    addItem: mocks.addItem,
    updateQty: mocks.updateQty,
    getItemQty: mocks.getItemQty,
  }),
}));
vi.mock("@/lib/auth/storefront-auth", () => ({
  useStorefrontAuth: () => ({ user: null }),
}));
vi.mock("@/lib/i18n/context", () => ({
  useI18n: () => ({ t: (k: string) => k, locale: "az" }),
}));
vi.mock("@/lib/settings/context", () => ({
  useSettings: () => ({ settings: { contact: { phone: "" } } }),
}));
vi.mock("@/hooks/use-toast", () => ({
  toastCartAdd: vi.fn(),
}));
vi.mock("@/components/storefront/ProductGallery", () => ({
  default: ({ badge }: { badge?: React.ReactNode }) => {
    mocks.galleryBadge = badge ?? null;
    return React.createElement("div", { "data-testid": "gallery" }, badge ?? null);
  },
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

const BASE_TEDDY = {
  id: "p-teddy",
  slug: "teddy-bear",
  price: 25,
  original_price: 50,
  is_on_sale: true,
  stock: 5,
  product_option_types: [
    {
      id: "ot-size",
      name: "Ölçü",
      sort_order: 0,
      product_option_values: [
        { id: "ov-30", value: "30 sm", sort_order: 0 },
        { id: "ov-50", value: "50 sm", sort_order: 1 },
      ],
    },
    {
      id: "ot-color",
      name: "Rəng",
      sort_order: 1,
      product_option_values: [
        { id: "ov-brown", value: "Qəhvəyi", sort_order: 0 },
        { id: "ov-white", value: "Ağ", sort_order: 1 },
      ],
    },
  ],
  product_variants: [
    {
      id: "v-30-brown",
      sku: "TB-30-B",
      price: 25,
      is_default: true,
      sort_order: 0,
      track_stock: true,
      variant_option_values: [{ option_value_id: "ov-30" }, { option_value_id: "ov-brown" }],
    },
    {
      id: "v-50-brown",
      sku: "TB-50-B",
      price: 60,
      is_default: false,
      sort_order: 1,
      track_stock: true,
      variant_option_values: [{ option_value_id: "ov-50" }, { option_value_id: "ov-brown" }],
    },
  ],
};

function renderDetail(product: Record<string, unknown>, availabilityPending = false) {
  return render(
    <ProductDetail
      product={product}
      images={[]}
      translation={{ title: "Teddy Bear", description: null }}
      comments={[]}
      locale="az"
      availabilityPending={availabilityPending}
    />,
  );
}

beforeEach(() => {
  mocks.search = "";
  mocks.galleryBadge = null;
  vi.clearAllMocks();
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

describe("ProductDetail variant behavior (#754 Phase 3 audit)", () => {
  it("renders option-less product without infinite loop (C1)", () => {
    const simple = { id: "p-simple", slug: "mug", price: 12, stock: 5, available_quantity: 5 };
    renderDetail(simple, false);
    expect(screen.getByTestId("price").textContent).toBe("12");
    expect(screen.queryByRole("radiogroup")).toBeNull();
  });

  it("re-picks first in-stock variant when availability finishes loading, unless user picked (H1)", () => {
    const pendingProduct = { ...BASE_TEDDY, _availabilityRows: [] };
    const { rerender } = renderDetail(pendingProduct, true);
    expect(screen.getByRole("radio", { name: /30 sm/ }).getAttribute("aria-checked")).toBe("true");

    const loadedProduct = {
      ...BASE_TEDDY,
      _availabilityRows: [
        { variant_id: "v-30-brown", available_quantity: 0 },
        { variant_id: "v-50-brown", available_quantity: 4 },
      ],
    };
    rerender(
      <ProductDetail
        product={loadedProduct}
        images={[]}
        translation={{ title: "Teddy Bear", description: null }}
        comments={[]}
        locale="az"
        availabilityPending={false}
      />,
    );
    expect(screen.getByRole("radio", { name: /50 sm/ }).getAttribute("aria-checked")).toBe("true");
    // M3: v-50-brown price (60) >= original_price (50) -> gallery sale badge hidden
    expect(screen.getByTestId("gallery").textContent).toBe("");

    // Now test user click overrides auto-pick on resolve
    cleanup();
    const { rerender: rerender2 } = renderDetail(pendingProduct, true);
    fireEvent.click(screen.getByRole("radio", { name: /30 sm/ }));
    rerender2(
      <ProductDetail
        product={loadedProduct}
        images={[]}
        translation={{ title: "Teddy Bear", description: null }}
        comments={[]}
        locale="az"
        availabilityPending={false}
      />,
    );
    expect(screen.getByRole("radio", { name: /30 sm/ }).getAttribute("aria-checked")).toBe("true");
    // M3: v-30-brown price (25) < original_price (50) -> gallery sale badge shown
    expect(screen.getByTestId("gallery").textContent).toContain("StoreBrowse.product.discount");
  });

  it("reacts to ?variant= changes on the same product (M2) and shows variantUnavailable on missing combo (M6)", () => {
    const product = {
      ...BASE_TEDDY,
      _availabilityRows: [
        { variant_id: "v-30-brown", available_quantity: 2 },
        { variant_id: "v-50-brown", available_quantity: 2 },
      ],
    };
    const { rerender } = renderDetail(product, false);
    expect(screen.getByTestId("price").textContent).toBe("25");

    mocks.search = "variant=v-50-brown";
    rerender(
      <ProductDetail
        product={product}
        images={[]}
        translation={{ title: "Teddy Bear", description: null }}
        comments={[]}
        locale="az"
        availabilityPending={false}
      />,
    );
    expect(screen.getByTestId("price").textContent).toBe("60");

    // Pick a missing combination (50 sm + Ağ)
    fireEvent.click(screen.getByRole("radio", { name: /Ağ/ }));
    expect(screen.getAllByText("ProductDetail.variantUnavailable").length).toBeGreaterThanOrEqual(1);
    const cta = screen.getByRole("button", { name: "ProductDetail.variantUnavailable" }) as HTMLButtonElement;
    expect(cta.disabled).toBe(true);
  });

  it("hides sale badge when product.is_on_sale is false even if original_price > activePrice (H2)", () => {
    const product = {
      ...BASE_TEDDY,
      is_on_sale: false,
      original_price: 50,
      _availabilityRows: [
        { variant_id: "v-30-brown", available_quantity: 2 },
        { variant_id: "v-50-brown", available_quantity: 2 },
      ],
    };
    renderDetail(product, false);
    expect(screen.getByTestId("price").textContent).toBe("25");
    expect(screen.getByTestId("gallery").textContent).toBe("");
  });

  it("shows variantOutOfStock (not the whole-product text) when a chosen option of a multi-variant product has no stock", () => {
    const product = {
      ...BASE_TEDDY,
      _availabilityRows: [
        { variant_id: "v-30-brown", available_quantity: 0 },
        { variant_id: "v-50-brown", available_quantity: 4 },
      ],
    };
    renderDetail(product, false);
    fireEvent.click(screen.getByRole("radio", { name: /30 sm/ }));
    expect(screen.getAllByText("ProductDetail.variantOutOfStock").length).toBeGreaterThanOrEqual(1);
    expect(screen.queryByText("StoreBrowse.product.outOfStock")).toBeNull();
  });

  it("keeps StoreBrowse.product.outOfStock for a single-variant product with no stock", () => {
    const single = { id: "p-solo", slug: "solo", price: 12, stock: 0, available_quantity: 0 };
    renderDetail(single, false);
    expect(screen.getByText("StoreBrowse.product.outOfStock")).toBeTruthy();
    expect(screen.queryByText("ProductDetail.variantOutOfStock")).toBeNull();
  });
});
