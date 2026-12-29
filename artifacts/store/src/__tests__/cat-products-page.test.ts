// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import React from "react";
import { render, fireEvent, waitFor, screen, cleanup } from "@testing-library/react";
import AdminProductsPage from "@/pages/admin/ProductsPage";
import { jsonResponse } from "@/__tests__/helpers/http";

const mocks = vi.hoisted(() => ({ adminFetchSpy: vi.fn(), navigateSpy: vi.fn(), t: (k: string) => k }));

// #541: these screens follow permissions; the tests render them as the owner.
vi.mock("@/lib/hooks/useAdminRole", async () => { const { adminRoleFor } = await import("./helpers/admin-role"); return { useAdminRole: () => adminRoleFor("admin") }; });
vi.mock("wouter", () => ({
  Link: ({ href, children, className }: { href: string; children: React.ReactNode; className?: string }) =>
    React.createElement("a", { href, className }, children),
  useSearch: () => "",
  useLocation: () => ["/admin/products", mocks.navigateSpy],
}));
vi.mock("@/lib/admin-fetch", () => ({ adminFetch: mocks.adminFetchSpy }));
vi.mock("@/lib/i18n/context", () => ({ useI18n: () => ({ t: mocks.t, locale: "en" }) }));
vi.mock("@/components/admin/CategoryFilter", () => ({ CategoryFilter: () => React.createElement("div") }));
vi.mock("@/components/admin/BulkPriceModal", () => ({ BulkPriceModal: () => null }));

const makeProduct = (id: string, title: string, on_hand: number, variant_count = 1, reserved_quantity = 0) => ({
  id, slug: id, sku: `SKU-${id}`, price: 20, stock: 0, on_hand, reserved_quantity, variant_count,
  is_featured: false, is_on_sale: false, is_deal_of_day: false, brand: "Acme", sort_order: 1,
  product_images: [], product_translations: [{ lang_code: "az", title }], product_categories: [],
});

beforeEach(() => vi.clearAllMocks());
afterEach(() => cleanup());

describe("CAT-003 & CAT-005 UI: ProductsPage stock display, delete errors, and bulk-flag", () => {
  it("displays variant on_hand (not legacy stock) and guards multi-variant StockCell", async () => {
    mocks.adminFetchSpy.mockResolvedValueOnce(
      jsonResponse({ products: [makeProduct("p-s", "Single Item", 7, 1), makeProduct("p-m", "Multi Item", 12, 3)], total: 2 }),
    );
    render(React.createElement(AdminProductsPage));
    await screen.findByText("Single Item");
    expect(screen.getByRole("button", { name: "7" })).toBeTruthy();
    expect(screen.getByRole("link", { name: /12.*\(3\)/ }).getAttribute("href")).toBe("/admin/products/p-m/edit");
  });

  // #658: a product with history is not deleted; the refusal offers to archive it instead.
  it("keeps row and offers to archive it when single DELETE returns 409 for history", async () => {
    mocks.adminFetchSpy
      .mockResolvedValueOnce(jsonResponse({ products: [makeProduct("p-hist", "Protected Product", 5)], total: 1 }))
      .mockResolvedValueOnce(jsonResponse({ error: "product_has_history" }, 409));

    render(React.createElement(AdminProductsPage));
    const row = (await screen.findByText("Protected Product")).closest("tr") as HTMLTableRowElement;
    const buttons = row.querySelectorAll("button");
    fireEvent.click(buttons[buttons.length - 1]);
    fireEvent.click(await screen.findByRole("button", { name: "Admin.Common.confirm" }));

    expect(await screen.findByText("Admin.Products.status.offerTitle")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Admin.Products.status.archive" })).toBeTruthy();
    expect(screen.getByText("Protected Product")).toBeTruthy();
  });

  it("removes only deleted items and reports failures on mixed 207 bulk delete", async () => {
    mocks.adminFetchSpy
      .mockResolvedValueOnce(jsonResponse({ products: [makeProduct("p-ok", "Deletable Item", 0), makeProduct("p-fail", "History Item", 4)], total: 2 }))
      .mockResolvedValueOnce(
        jsonResponse({ error: "1 product(s) could not be deleted", count: 1, deleted: ["p-ok"], failed: [{ id: "p-fail", error: "FK" }] }, 207),
      );

    render(React.createElement(AdminProductsPage));
    await screen.findByText("Deletable Item");
    fireEvent.click(screen.getAllByRole("checkbox")[0]);
    fireEvent.click(screen.getByRole("button", { name: "Admin.Common.delete" }));
    fireEvent.click(await screen.findByRole("button", { name: "Admin.Common.confirm" }));

    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain("Admin.Products.bulkNotDeleted");
    await waitFor(() => expect(screen.queryByText("Deletable Item")).toBeNull());
    expect(screen.getByText("History Item")).toBeTruthy();
  });

  it("surfaces error when bulk-flag returns 404 without mutating state", async () => {
    mocks.adminFetchSpy
      .mockResolvedValueOnce(jsonResponse({ products: [makeProduct("p-1", "Item One", 3)], total: 1 }))
      .mockResolvedValueOnce(jsonResponse({ error: "No matching products found", count: 0, updatedIds: [] }, 404));

    render(React.createElement(AdminProductsPage));
    await screen.findByText("Item One");
    fireEvent.click(screen.getAllByRole("checkbox")[0]);
    fireEvent.click(screen.getByRole("button", { name: "Admin.BulkBar.setFeatured" }));

    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain("No matching products found");
    expect(screen.queryByText("Admin.Products.flagFeatured")).toBeNull();
  });

  it("uses selectAll aria-label on header checkbox and shows reserved stock sub-label when reserved > 0", async () => {
    mocks.adminFetchSpy.mockResolvedValueOnce(
      jsonResponse({
        products: [
          makeProduct("p-res", "Reserved Item", 75, 1, 2),
          makeProduct("p-free", "Free Item", 10, 1, 0),
        ],
        total: 2,
      }),
    );
    render(React.createElement(AdminProductsPage));
    await screen.findByText("Reserved Item");

    const selectAllCheckbox = screen.getByRole("checkbox", { name: "Admin.Common.selectAll" });
    expect(selectAllCheckbox).toBeTruthy();
    expect(screen.getByText("Admin.StockCell.reservedSub")).toBeTruthy();
  });
});
