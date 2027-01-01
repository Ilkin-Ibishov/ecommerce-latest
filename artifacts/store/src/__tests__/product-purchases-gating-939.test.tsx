// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import React from "react";
import { render, screen, cleanup } from "@testing-library/react";

// #939 AC8: the "Alış" panel shows only on an existing product and only with stock.view. The side column's other
// panels are stubbed: this file checks only where the panel is mounted.
vi.mock("@/pages/admin/product-form/PurchasesPanel", () => ({
  PurchasesPanel: ({ productId }: { productId: string }) => React.createElement("div", { "data-testid": "purchases-stub" }, productId),
}));
vi.mock("@/pages/admin/product-form/StatusPanel", () => ({ StatusPanel: () => null }));
vi.mock("@/pages/admin/product-form/PricePanel", () => ({ PricePanel: () => null }));
vi.mock("@/pages/admin/product-form/IdentityPanel", () => ({ IdentityPanel: () => null }));
vi.mock("@/pages/admin/product-form/FormSections", () => ({ CategoriesSection: () => null }));

import { ProductFormSidebar } from "@/pages/admin/product-form/ProductFormSidebar";

type SidebarProps = Parameters<typeof ProductFormSidebar>[0];
const base = {
  form: { fieldErrors: {}, clearFieldError: () => {}, status: "active", setStatus: () => {}, stock: 0, matrixRows: [] },
  formIdPrefix: "f", copy: {}, canManage: true, canCreateMatrix: false, brandSuggestions: [],
} as unknown as Omit<SidebarProps, "productId" | "canSeePurchases">;

afterEach(cleanup);

describe("ProductFormSidebar: Alış panel gating (#939 AC8)", () => {
  it("mounts the panel for an existing product with stock.view", () => {
    render(React.createElement(ProductFormSidebar, { ...base, productId: "p-1", canSeePurchases: true }));
    expect(screen.getByTestId("purchases-stub").textContent).toBe("p-1");
  });

  it("leaves it out without stock.view, and on a new product", () => {
    render(React.createElement(ProductFormSidebar, { ...base, productId: "p-1", canSeePurchases: false }));
    expect(screen.queryByTestId("purchases-stub")).toBeNull();
    cleanup();
    render(React.createElement(ProductFormSidebar, { ...base, productId: undefined, canSeePurchases: true }));
    expect(screen.queryByTestId("purchases-stub")).toBeNull();
  });
});
