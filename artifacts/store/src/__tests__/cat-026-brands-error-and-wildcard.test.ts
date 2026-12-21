// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import React from "react";
import { render, screen, fireEvent, waitFor, cleanup } from "@testing-library/react";

const mocks = vi.hoisted(() => ({
  adminFetchSpy: vi.fn(),
  listResult: {
    rows: [] as unknown[],
    count: 0,
    loading: false,
    error: null,
    page: 1,
    totalPages: 1,
    search: "",
    searchInput: "",
    setSearchInput: vi.fn(),
    refetch: vi.fn(),
  },
}));

// #541: these screens follow permissions; the tests render them as the owner.
vi.mock("@/lib/hooks/useAdminRole", async () => { const { adminRoleFor } = await import("./helpers/admin-role"); return { useAdminRole: () => adminRoleFor("admin") }; });
vi.mock("@/lib/admin-fetch", () => ({ adminFetch: mocks.adminFetchSpy, adminJson: vi.fn() }));
vi.mock("@/lib/api", () => ({ apiUrl: (p: string) => `/api${p}` }));
vi.mock("@/lib/i18n/context", () => ({ useI18n: () => ({ t: (k: string) => k }) }));
// Stable result object: BrandsPage syncs rows into state in an effect, so a fresh `rows: []`
// on every render would re-trigger it forever.
vi.mock("@/lib/hooks/useAdminList", () => ({ useAdminList: () => mocks.listResult }));
vi.mock("@/lib/hooks/useConfirm", () => ({
  useConfirm: () => ({ confirm: vi.fn(), dialogProps: { open: false, title: "", message: "", onConfirm: vi.fn(), onCancel: vi.fn() } }),
}));
import BrandsPage from "@/pages/admin/BrandsPage";

beforeEach(() => vi.clearAllMocks());
afterEach(() => cleanup());

describe("CAT-026: brand form error messages and LIKE wildcard escaping", () => {
  it("shows nameRequired for empty name and saveFailed banner (not invalidUrl) for network failure", async () => {
    mocks.adminFetchSpy.mockResolvedValueOnce(new Response(JSON.stringify([]), { status: 200 }));
    render(React.createElement(BrandsPage));

    fireEvent.click(screen.getByRole("button", { name: /Admin\.Brands\.addBrand/ }));
    fireEvent.click(screen.getByRole("button", { name: "Admin.Brands.save" }));

    expect(await screen.findByText("Admin.Brands.nameRequired")).toBeTruthy();
    expect(screen.queryByText("Admin.Brands.nameExists")).toBeNull();

    fireEvent.change(screen.getByLabelText("Admin.Brands.brandName"), { target: { value: "Acme" } });
    fireEvent.change(screen.getByLabelText("Admin.Brands.logoUrl"), { target: { value: "https://cdn.example.com/a.svg" } });
    mocks.adminFetchSpy.mockRejectedValueOnce(new TypeError("Network down"));
    fireEvent.click(screen.getByRole("button", { name: "Admin.Brands.save" }));

    await waitFor(() => {
      expect(screen.getByRole("alert").textContent).toContain("Admin.Brands.saveFailed");
    });
    expect(screen.queryByText("Admin.Brands.invalidUrl")).toBeNull();
  });
});
