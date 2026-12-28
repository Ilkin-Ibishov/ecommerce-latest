// @vitest-environment jsdom
// #785 US-4: the all-products page passes the "From" price through to the card (it was dropped on test.satio.website).
import { describe, it, expect, vi, afterEach } from "vitest";
import React from "react";
import { render, waitFor, cleanup } from "@testing-library/react";

const grid = vi.hoisted(() => ({ props: [] as Array<{ products: Array<Record<string, unknown>> }> }));

vi.mock("wouter", () => ({
  Link: ({ href, children }: { href: string; children: React.ReactNode }) => React.createElement("a", { href }, children),
  useLocation: () => ["/az/products", vi.fn()],
  useSearch: () => "",
}));
vi.mock("@/lib/i18n/context", () => ({ useI18n: () => ({ t: (k: string) => k, locale: "az" }) }));
vi.mock("@/lib/usePageTitle", () => ({ usePageTitle: () => {} }));
vi.mock("@/lib/api-client", () => ({ apiFetch: () => Promise.resolve(null) }));
vi.mock("@/lib/supabase/client", () => ({ createClient: () => ({}) }));
vi.mock("@/lib/queries/public-categories", () => ({ fetchPublicCategories: () => Promise.resolve([]), buildMenu: () => [] }));
vi.mock("@/lib/queries/storefront-reads", () => ({
  selectInStockProductIds: vi.fn(),
  buildProductsPageQuery: () =>
    Promise.resolve({ data: [{ id: "p1", slug: "p1", price: 165, product_translations: [], product_images: [] }], count: 1 }),
  fetchListingSummary: () => Promise.resolve(new Map([["p1", { available: 5, variantCount: 2, fromPrice: 105 }]])),
}));
vi.mock("@/components/storefront/ProductGrid", () => ({
  ProductGrid: (props: { products: Array<Record<string, unknown>> }) => {
    grid.props.push(props);
    return null;
  },
}));

afterEach(() => cleanup());

describe("ProductsPage", () => {
  it("gives the card the variants' from-price and count", async () => {
    const { default: ProductsPage } = await import("@/pages/storefront/ProductsPage");
    render(React.createElement(ProductsPage, { locale: "az" }));
    await waitFor(() => expect(grid.props.some((p) => p.products.length > 0)).toBe(true));
    const card = grid.props.filter((p) => p.products.length > 0).at(-1)!.products[0];
    expect(card).toMatchObject({ id: "p1", fromPrice: 105, variantCount: 2 });
  });
});
