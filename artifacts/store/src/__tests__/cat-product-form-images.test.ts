// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import React from "react";
import { render, fireEvent, waitFor, screen, cleanup } from "@testing-library/react";
import ProductFormPage from "@/pages/admin/ProductFormPage";

const mocks = vi.hoisted(() => ({
  adminJsonSpy: vi.fn(),
  navigateSpy: vi.fn(),
}));

// #541: these screens follow permissions; the tests render them as the owner.
vi.mock("@/lib/hooks/useAdminRole", async () => { const { adminRoleFor } = await import("./helpers/admin-role"); return { useAdminRole: () => adminRoleFor("admin") }; });
vi.mock("wouter", () => ({
  Link: ({ href, children, className }: { href: string; children: React.ReactNode; className?: string }) =>
    React.createElement("a", { href, className }, children),
  useLocation: () => ["/admin/products/prod-1/edit", mocks.navigateSpy],
}));

vi.mock("@/lib/admin-fetch", () => ({
  adminFetch: vi.fn(),
  adminJson: mocks.adminJsonSpy,
}));

vi.mock("@/lib/i18n/context");

vi.mock("@/components/admin/ProductImagePanel", () => ({
  ProductImagePanel: () => React.createElement("div", { "data-testid": "image-panel" }, "ImagePanel"),
}));

vi.mock("@/components/admin/ProductVariantManager", () => ({
  ProductVariantManager: () => React.createElement("div", { "data-testid": "variant-manager" }, "VariantManager"),
}));

// #939: the Alış panel reads its own API; this test is about the form, so the panel is left out.
vi.mock("@/pages/admin/product-form/PurchasesPanel", () => ({ PurchasesPanel: () => null }));
vi.mock("@/lib/supabase/client", () => ({
  createClient: () => ({
    from: (table: string) => {
      if (table === "categories") {
        return {
          select: () => ({
            order: async () => ({ data: [], error: null }),
          }),
        };
      }
      if (table === "products") {
        return {
          select: () => ({
            eq: () => ({
              single: async () => ({
                data: {
                  id: "prod-1",
                  sku: "SKU-1",
                  slug: "sample-product",
                  price: 45,
                  stock: 0,
                  sort_order: 0,
                  is_featured: false,
                  is_on_sale: false,
                  is_deal_of_day: false,
                  brand: "Acme",
                  original_price: null,
                  product_translations: [{ lang_code: "az", title: "Original Title", description: "" }],
                  product_images: [
                    { id: "img-1", url: "https://cdn.example.com/old.jpg", alt_text: "", sort_order: 0, source: "upload" },
                  ],
                  product_categories: [{ category_id: "c-1" }], // S12b: a saved product has its one category
                },
                error: null,
              }),
            }),
          }),
        };
      }
      if (table === "product_specs") {
        return {
          select: () => ({
            eq: () => ({
              order: async () => ({ data: [], error: null }),
            }),
          }),
        };
      }
      throw new Error(`Unexpected table: ${table}`);
    },
  }),
}));

beforeEach(() => {
  vi.clearAllMocks();
});

afterEach(() => {
  cleanup();
});

describe("CAT-006 UI: ProductFormPage omits images in edit mode PATCH", () => {
  it("does not include images in the PATCH payload when saving an existing product", async () => {
    mocks.adminJsonSpy.mockResolvedValueOnce({ success: true });

    render(React.createElement(ProductFormPage, { productId: "prod-1" }));

    const saveBtn = await screen.findByRole("button", { name: "Admin.ProductForm.saveProduct" });
    fireEvent.click(saveBtn);

    await waitFor(() => {
      expect(mocks.adminJsonSpy).toHaveBeenCalledTimes(1);
    });

    const [url, options] = mocks.adminJsonSpy.mock.calls[0];
    expect(String(url)).toContain("/admin/products/prod-1");
    expect(options.method).toBe("PATCH");
    const sentBody = JSON.parse(options.body);
    expect(sentBody).not.toHaveProperty("images");
    expect(sentBody.slug).toBe("sample-product");
  });
});
