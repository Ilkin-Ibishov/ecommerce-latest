// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import React from "react";
import { render, screen, cleanup, waitFor } from "@testing-library/react";

const mocks = vi.hoisted(() => ({
  roleState: { role: "admin" as "admin" | "staff" | null, isAdmin: true, isStaff: false, loading: false },
  adminJson: vi.fn(),
}));

vi.mock("@/lib/hooks/useAdminRole", async () => { const { adminRoleFor } = await import("./helpers/admin-role"); return { useAdminRole: () => adminRoleFor(mocks.roleState.role, { loading: mocks.roleState.loading }) }; });
vi.mock("@/lib/admin-fetch", () => ({ adminJson: mocks.adminJson }));
vi.mock("@/lib/api", () => ({ apiUrl: (p: string) => `/api${p}` }));
vi.mock("@/lib/i18n/context");
vi.mock("wouter", () => ({
  Link: ({ children, href }: { children: React.ReactNode; href: string }) => React.createElement("a", { href }, children),
  useLocation: () => ["/admin/suppliers", vi.fn()],
  useSearch: () => "",
}));

import SuppliersPage from "@/pages/admin/SuppliersPage";
import ReorderPage from "@/pages/admin/ReorderPage";
import StocktakeVariancePage, { formatLocalTime } from "@/pages/admin/StocktakeVariancePage";

beforeEach(() => {
  vi.clearAllMocks();
  mocks.roleState = { role: "admin", isAdmin: true, isStaff: false, loading: false };
});
afterEach(() => cleanup());

describe("STK-012, STK-017, STK-018 UI fixes", () => {
  it("STK-012 UI: SuppliersPage hides Delete button from staff", async () => {
    mocks.roleState = { role: "staff", isAdmin: false, isStaff: true, loading: false };
    mocks.adminJson.mockResolvedValueOnce([{ id: "s1", name: "Vendor A", contact_info: null, notes: null, is_active: true }]);
    render(React.createElement(SuppliersPage));
    await screen.findByText("Vendor A");
    expect(screen.queryByRole("button", { name: "Admin.Common.delete" })).toBeNull();
  });

  it("STK-017 UI: StocktakeVariancePage translates title and formats local time", async () => {
    mocks.adminJson.mockResolvedValueOnce({
      stocktake: { id: "st-1", stocktake_number: "ST-1000001", title: "Count", status: "draft", is_opening_count: false, posting_date: null, notes: null },
      items: [{
        variant_id: "v1", sku: "SKU1", product_title: "Çay",
        product_translations: [{ lang_code: "az", title: "Çay" }, { lang_code: "en", title: "English Tea" }],
        category_name: null, scan_count: 2, resolution_status: "unresolved_conflict",
        counted_quantity: 5, snapshot_on_hand: 5, current_on_hand: 5, variance_quantity: 0,
        unit_cost: 2, opening_unit_cost: null, variance_value: 0, is_unvalued: false,
        has_interleaved_movements: true, interleaved_window: { start: "2026-12-01T10:00:00Z", end: "2026-12-01T11:30:00Z" },
        contributing_lines: [],
      }],
      summary: { shrinkage_value: 0, unvalued_shrinkage_units: 0, total_items_counted: 1, discrepant_items_count: 0, uncounted_variants_count: 0, unresolved_conflicts_count: 1 },
    });
    render(React.createElement(StocktakeVariancePage, { id: "st-1" }));
    expect(await screen.findByText("English Tea")).toBeTruthy();
    expect(formatLocalTime("2026-12-01T10:00:00Z")).toBe(new Date("2026-12-01T10:00:00Z").toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }));
  });

  it("STK-018: ReorderPage shows ownerOnlyNotice to staff without skeleton or API request", async () => {
    mocks.roleState = { role: "staff", isAdmin: false, isStaff: true, loading: false };
    render(React.createElement(ReorderPage));
    await waitFor(() => expect(screen.getByText("Admin.Reorder.ownerOnlyNotice")).toBeTruthy());
    expect(mocks.adminJson).not.toHaveBeenCalled();
    expect(screen.queryByRole("button", { name: "Common.retry" })).toBeNull();
  });
});
