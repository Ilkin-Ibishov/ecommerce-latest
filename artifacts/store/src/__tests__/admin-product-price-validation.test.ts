// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import React from "react";
import { render, fireEvent, screen, cleanup } from "@testing-library/react";

const mocks = vi.hoisted(() => ({
  adminJsonSpy: vi.fn(),
  navigateSpy: vi.fn(),
}));

// #541: these screens follow permissions; the tests render them as the owner.
vi.mock("@/lib/hooks/useAdminRole", async () => { const { adminRoleFor } = await import("./helpers/admin-role"); return { useAdminRole: () => adminRoleFor("admin") }; });
vi.mock("wouter", () => ({
  Link: ({ href, children, className }: { href: string; children: React.ReactNode; className?: string }) =>
    React.createElement("a", { href, className }, children),
  useLocation: () => ["/admin/products/new", mocks.navigateSpy],
}));
vi.mock("@/lib/admin-fetch", () => ({
  AdminApiError: class AdminApiError extends Error {
    code?: string;
    constructor(msg: string, _status?: number, data?: { code?: string }) {
      super(msg);
      this.code = data?.code;
    }
  },
  adminFetch: vi.fn(),
  adminJson: mocks.adminJsonSpy,
}));
vi.mock("@/lib/i18n/context");
vi.mock("@/components/admin/ProductImagePanel", () => ({ ProductImagePanel: () => null }));
vi.mock("@/components/admin/ProductVariantManager", () => ({ ProductVariantManager: () => null }));
vi.mock("@/lib/supabase/client", () => ({
  createClient: () => ({
    from: () => ({ select: () => ({ order: async () => ({ data: [], error: null }) }) }),
  }),
}));

import ProductFormPage from "@/pages/admin/ProductFormPage";

beforeEach(() => vi.clearAllMocks());
afterEach(() => cleanup());

describe("SF-02/AD-01: ProductFormPage price validation", () => {
  it("sets min=0.01, step=0.01, required ONLY on price input and shows localized error", async () => {
    render(React.createElement(ProductFormPage));

    const priceInput = screen.getByLabelText("Admin.ProductForm.labelPrice") as HTMLInputElement;
    const origInput = screen.getByLabelText("Admin.ProductForm.labelOriginalPrice") as HTMLInputElement;

    expect(priceInput.min).toBe("0.01");
    expect(priceInput.step).toBe("0.01");
    expect(priceInput.required).toBe(true);

    expect(origInput.min).toBe("0");
    expect(origInput.step).toBe("0.01");
    expect(origInput.required).toBe(false);

    fireEvent.change(screen.getByLabelText("Admin.ProductForm.labelSlug"), { target: { value: "valid-slug" } });
    fireEvent.change(screen.getByLabelText("Admin.ProductForm.labelTitle"), { target: { value: "Sample" } });
    fireEvent.change(priceInput, { target: { value: "0" } });
    fireEvent.click(screen.getByRole("button", { name: "Admin.ProductForm.saveProduct" }));

    const alerts = await screen.findAllByRole("alert");
    expect(alerts.some((el) => (el.textContent ?? "").includes("Admin.ProductForm.invalidPrice"))).toBe(true);
    expect(mocks.adminJsonSpy).not.toHaveBeenCalled();
  });

  it("does not show misleading slugRequired when title is simply empty on /new (#754)", async () => {
    render(React.createElement(ProductFormPage));
    fireEvent.click(screen.getByRole("button", { name: "Admin.ProductForm.saveProduct" }));

    const alerts = await screen.findAllByRole("alert");
    expect(alerts.some((el) => (el.textContent ?? "").includes("Admin.ProductForm.validationError"))).toBe(true);
    expect(alerts.some((el) => (el.textContent ?? "").includes("Admin.ProductForm.slugRequired"))).toBe(false);
    expect(mocks.adminJsonSpy).not.toHaveBeenCalled();
  });
});
