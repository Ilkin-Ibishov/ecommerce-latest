// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import React from "react";
import { render, fireEvent, waitFor, screen, cleanup } from "@testing-library/react";
import AdminProductsPage from "@/pages/admin/ProductsPage";

const mocks = vi.hoisted(() => ({
  adminFetchSpy: vi.fn(),
  navigateSpy: vi.fn(),
  t: (k: string) => k,
}));

vi.mock("wouter", () => ({
  Link: ({ href, children, className }: { href: string; children: React.ReactNode; className?: string }) =>
    React.createElement("a", { href, className }, children),
  useSearch: () => "",
  useLocation: () => ["/admin/products", mocks.navigateSpy],
}));

vi.mock("@/lib/admin-fetch", () => ({
  adminFetch: mocks.adminFetchSpy,
}));

vi.mock("@/lib/i18n/context", () => ({
  useI18n: () => ({ t: mocks.t, locale: "en" }),
}));

vi.mock("@/components/admin/CategoryFilter", () => ({
  CategoryFilter: () => React.createElement("div", { "data-testid": "category-filter" }),
}));

vi.mock("@/components/admin/BulkPriceModal", () => ({
  BulkPriceModal: () => null,
}));

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

beforeEach(() => {
  vi.clearAllMocks();
});

afterEach(() => {
  cleanup();
});

describe("CAT-003 & CAT-005 UI: ProductsPage stock display and delete error handling", () => {
  it("displays variant on_hand (not legacy stock) and guards multi-variant StockCell", async () => {
    mocks.adminFetchSpy.mockResolvedValueOnce(
      jsonResponse({
        products: [
          {
            id: "p-single",
            slug: "single",
            sku: "SKU-S",
            price: 15,
            stock: 0,
            on_hand: 7,
            variant_count: 1,
            is_featured: false,
            is_on_sale: false,
            is_deal_of_day: false,
            brand: "Acme",
            sort_order: 1,
            product_images: [],
            product_translations: [{ lang_code: "az", title: "Single Item" }],
            product_categories: [],
          },
          {
            id: "p-multi",
            slug: "multi",
            sku: "SKU-M",
            price: 25,
            stock: 0,
            on_hand: 12,
            variant_count: 3,
            is_featured: false,
            is_on_sale: false,
            is_deal_of_day: false,
            brand: "Acme",
            sort_order: 2,
            product_images: [],
            product_translations: [{ lang_code: "az", title: "Multi Item" }],
            product_categories: [],
          },
        ],
        total: 2,
      }),
    );

    render(React.createElement(AdminProductsPage));

    await screen.findByText("Single Item");
    expect(screen.getByRole("button", { name: "7" })).toBeTruthy();
    const multiLink = screen.getByRole("link", { name: /12.*\(3\)/ });
    expect(multiLink.getAttribute("href")).toBe("/admin/products/p-multi/edit");
  });

  it("keeps row and shows error alert when single DELETE /admin/products/:id returns 409", async () => {
    mocks.adminFetchSpy
      .mockResolvedValueOnce(
        jsonResponse({
          products: [
            {
              id: "p-hist",
              slug: "hist",
              sku: "SKU-H",
              price: 20,
              on_hand: 5,
              variant_count: 1,
              is_featured: false,
              is_on_sale: false,
              is_deal_of_day: false,
              brand: null,
              sort_order: 1,
              product_images: [],
              product_translations: [{ lang_code: "az", title: "Protected Product" }],
              product_categories: [],
            },
          ],
          total: 1,
        }),
      )
      .mockResolvedValueOnce(
        jsonResponse({ error: "Cannot delete product because it has stock or sales history" }, 409),
      );

    render(React.createElement(AdminProductsPage));
    const row = (await screen.findByText("Protected Product")).closest("tr") as HTMLTableRowElement;
    const buttons = row.querySelectorAll("button");
    fireEvent.click(buttons[buttons.length - 1]);

    const confirmBtn = await screen.findByRole("button", { name: "Confirm" });
    fireEvent.click(confirmBtn);

    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain("stock or sales history");
    expect(screen.getByText("Protected Product")).toBeTruthy();
  });

  it("removes only deleted items and reports failures on mixed 207 bulk delete", async () => {
    mocks.adminFetchSpy
      .mockResolvedValueOnce(
        jsonResponse({
          products: [
            {
              id: "p-ok",
              slug: "ok",
              sku: "SKU-1",
              price: 10,
              on_hand: 0,
              variant_count: 1,
              is_featured: false,
              is_on_sale: false,
              is_deal_of_day: false,
              brand: null,
              sort_order: 1,
              product_images: [],
              product_translations: [{ lang_code: "az", title: "Deletable Item" }],
              product_categories: [],
            },
            {
              id: "p-fail",
              slug: "fail",
              sku: "SKU-2",
              price: 10,
              on_hand: 4,
              variant_count: 1,
              is_featured: false,
              is_on_sale: false,
              is_deal_of_day: false,
              brand: null,
              sort_order: 2,
              product_images: [],
              product_translations: [{ lang_code: "az", title: "History Item" }],
              product_categories: [],
            },
          ],
          total: 2,
        }),
      )
      .mockResolvedValueOnce(
        jsonResponse(
          {
            success: false,
            error: "1 product(s) could not be deleted: Cannot delete product because it has stock or sales history",
            count: 1,
            deleted: ["p-ok"],
            failed: [{ id: "p-fail", error: "Cannot delete product because it has stock or sales history" }],
          },
          207,
        ),
      );

    render(React.createElement(AdminProductsPage));
    await screen.findByText("Deletable Item");

    const checkboxes = screen.getAllByRole("checkbox");
    fireEvent.click(checkboxes[0]); // select all

    const bulkDeleteBtn = screen.getByRole("button", { name: "Admin.Common.delete" });
    fireEvent.click(bulkDeleteBtn);

    const confirmBtn = await screen.findByRole("button", { name: "Confirm" });
    fireEvent.click(confirmBtn);

    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain("could not be deleted");
    await waitFor(() => {
      expect(screen.queryByText("Deletable Item")).toBeNull();
    });
    expect(screen.getByText("History Item")).toBeTruthy();
  });
});
