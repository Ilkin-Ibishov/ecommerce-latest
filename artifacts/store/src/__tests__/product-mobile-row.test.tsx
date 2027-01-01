import { describe, it, expect, vi } from "vitest";
import { productMobileRow } from "@/pages/admin/products/product-mobile-row";
import type { ProductListItem } from "@/pages/admin/products/ProductRow";

// #943 A1: a product on a phone has no bare icons; its steps are labelled lines in the "⋯" sheet, delete last.
const base = {
  t: (k: string) => k,
  locale: "az",
  editHref: (p: ProductListItem) => `/admin/products/${p.id}/edit`,
  isSelected: () => false,
  onToggle: vi.fn(),
  onDuplicate: vi.fn(),
  onDelete: vi.fn(),
  onStatus: vi.fn(),
};
const product = (status?: string): ProductListItem => ({ id: "p1", price: 12, on_hand: 3, sku: "A-1", status });

describe("productMobileRow", () => {
  it("opens the product and lists steps for the status it has", () => {
    const row = productMobileRow({ ...base, canManage: true })(product("hidden"));
    expect(row.href).toBe("/admin/products/p1/edit");
    expect(row.actions?.map((a) => a.label)).toEqual([
      "Admin.Products.duplicate",
      "Admin.Products.status.show",
      "Admin.Products.status.archive",
      "Admin.Common.delete",
    ]);
    expect(row.actions?.at(-1)?.danger).toBe(true);
  });

  it("gives a seller without products.manage no steps", () => {
    const row = productMobileRow({ ...base, canManage: false })(product());
    expect(row.actions).toEqual([]);
    expect(row.meta).toContain("Admin.Products.colStock: 3");
  });
});
