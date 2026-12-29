// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import React from "react";
import { render, fireEvent, screen, cleanup, waitFor } from "@testing-library/react";
import { Router } from "wouter";
import { memoryLocation } from "wouter/memory-location";

const mocks = vi.hoisted(() => ({
  adminFetchSpy: vi.fn(),
  adminJsonSpy: vi.fn(),
  supabaseRows: { products: [] as Array<Record<string, unknown>>, categories: [] as Array<Record<string, unknown>> },
}));

vi.mock("@/lib/admin-fetch", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/admin-fetch")>()),
  adminFetch: mocks.adminFetchSpy,
  adminJson: mocks.adminJsonSpy,
}));
vi.mock("@/lib/api", () => ({ apiUrl: (p: string) => `/api${p}` }));
vi.mock("@/lib/i18n/context");
vi.mock("@/lib/hooks/useAdminRole", async () => {
  const { adminRoleFor } = await import("./helpers/admin-role");
  return { useAdminRole: () => adminRoleFor("admin") };
});
vi.mock("@/components/admin/CreateDepositModal", () => ({ CreateDepositModal: () => null }));
vi.mock("@/components/admin/CategoryFilter", () => ({ CategoryFilter: () => null }));
vi.mock("@/components/admin/SearchInput", () => ({
  SearchInput: ({ value, onChange }: { value: string; onChange: (v: string) => void }) =>
    React.createElement("input", {
      "aria-label": "Search",
      value,
      onChange: (e: React.ChangeEvent<HTMLInputElement>) => onChange(e.target.value),
    }),
}));
vi.mock("@/components/admin/SortableHeader", () => ({
  SortableHeader: ({ label }: { label: string }) => React.createElement("th", null, label),
}));
vi.mock("@/components/admin/StockCell", () => ({
  StockCell: ({ stock }: { stock: number }) => React.createElement("span", null, stock),
}));
vi.mock("@/components/admin/CSVExportButton", () => ({ CSVExportButton: () => null }));
vi.mock("@/lib/supabase/client", () => ({
  createClient: () => ({
    from: (table: string) => {
      if (table === "categories") {
        return { select: () => ({ order: async () => ({ data: mocks.supabaseRows.categories, error: null }) }) };
      }
      if (table === "products") {
        return { select: () => ({ order: async () => ({ data: mocks.supabaseRows.products, error: null }) }) };
      }
      return { select: () => ({ eq: () => ({ single: async () => ({ data: null, error: null }) }) }) };
    },
  }),
}));

import AdminInventoryPage from "@/pages/admin/InventoryPage";
import ReorderPage from "@/pages/admin/ReorderPage";
import { FilterTabs } from "@/pages/admin/inventory/FilterTabs";
import { TodayTiles } from "@/pages/admin/dashboard/TodayTiles";
import { lowStockOnlyCount } from "@/pages/admin/dashboard/queue-items";
import { jsonResponse as jsonRes } from "@/__tests__/helpers/http";

beforeEach(() => {
  vi.clearAllMocks();
  mocks.supabaseRows = { products: [], categories: [] };
});
afterEach(() => cleanup());

describe("Issue #753 UI fixes", () => {
  it("activates ?filter=low_stock on InventoryPage from URL search params and updates URL on tab click", async () => {
    mocks.supabaseRows.products = [
      { id: "p-low", slug: "low", sku: "L1", price: 10, brand: null, product_translations: [{ lang_code: "en", title: "Low Candle" }], product_images: [], product_categories: [] },
      { id: "p-ok", slug: "ok", sku: "H1", price: 10, brand: null, product_translations: [{ lang_code: "en", title: "Healthy Vase" }], product_images: [], product_categories: [] },
    ];
    mocks.adminFetchSpy
      .mockResolvedValueOnce(jsonRes({
        rows: [
          { product_id: "p-low", on_hand: 2, reserved_quantity: 0, available_quantity: 2, deficit_quantity: 0 },
          { product_id: "p-ok", on_hand: 25, reserved_quantity: 0, available_quantity: 25, deficit_quantity: 0 },
        ],
      }))
      .mockResolvedValueOnce(jsonRes({ variants: [{ product_id: "p-low", status: "low" }] }));

    const loc = memoryLocation({ path: "/admin/inventory", searchPath: "filter=low_stock", record: true });
    render(React.createElement(Router, { hook: loc.hook, searchHook: loc.searchHook, children: React.createElement(AdminInventoryPage) }));

    await screen.findByText("Low Candle");
    expect(screen.queryByText("Healthy Vase")).toBeNull();
    const lowBtn = screen.getByRole("button", { name: /^Admin\.Inventory\.filterLowStock/ });
    expect(lowBtn.getAttribute("aria-pressed")).toBe("true");

    fireEvent.click(screen.getByRole("button", { name: /^Admin\.Inventory\.filterAll/ }));
    await screen.findByText("Healthy Vase");
    expect(loc.history.at(-1)).toBe("/admin/inventory");
  });

  it("ReorderPage empty state explains missing sales history and links to low-stock inventory", async () => {
    mocks.adminJsonSpy.mockResolvedValueOnce({ suggestions: [], count: 0 });
    const { hook } = memoryLocation({ path: "/admin/inventory/reorder" });
    render(React.createElement(Router, { hook, children: React.createElement(ReorderPage) }));

    await screen.findByText("Admin.Reorder.emptyState");
    expect(screen.getByText("Admin.Reorder.emptyHint")).toBeTruthy();
    const link = screen.getByRole("link", { name: "Admin.Reorder.viewLowStock" });
    expect(link.getAttribute("href")).toBe("/admin/inventory?filter=low_stock");
  });

  it("ReorderPage shows search-specific empty message when search matches nothing", async () => {
    mocks.adminJsonSpy.mockResolvedValueOnce({
      suggestions: [{
        variant_id: "v-1", product_id: "p-1", product_title: "Gift Box", variant_sku: "GB-1",
        barcode: null, unit_of_measure: "pcs", supplier_id: null, supplier_name: null, supplier_contact: null,
        on_hand: 1, reserved_quantity: 0, available_quantity: 1, units_sold_window: 5, sales_count: 4,
        velocity: 0.2, days_of_cover: 5, suggested_qty: 11, has_enough_data: true,
      }],
      count: 1,
    });
    const { hook } = memoryLocation({ path: "/admin/inventory/reorder" });
    render(React.createElement(Router, { hook, children: React.createElement(ReorderPage) }));

    await screen.findByText("Gift Box");
    fireEvent.change(screen.getByLabelText("Search"), { target: { value: "nonexistent" } });
    await waitFor(() => expect(screen.getByText("Admin.Reorder.emptySearch")).toBeTruthy());
    expect(screen.queryByText("Admin.Reorder.emptyState")).toBeNull();
  });

  it("FilterTabs wraps chips on mobile viewports instead of clipping horizontally", () => {
    render(
      React.createElement(FilterTabs, {
        filters: [
          { key: "all", label: "All" },
          { key: "out_of_stock", label: "Out" },
          { key: "low_stock", label: "Low" },
          { key: "not_selling", label: "Not selling" },
          { key: "healthy", label: "Healthy" },
        ],
        filter: "all",
        setFilter: vi.fn(),
        loading: false,
        counts: { all: 10, out_of_stock: 1, low_stock: 2, not_selling: 3, healthy: 4, deficit: 0 },
        notSellingDays: 90,
        setNotSellingDays: vi.fn(),
        deadStockLoading: false,
      }),
    );

    const group = screen.getByRole("group", { name: "Admin.StockUi.inventory.filterLabel" });
    expect(group.className).toContain("flex-wrap");
    expect(group.className).not.toContain("overflow-x-auto");
  });

  it("aligns TodayTiles low-stock count with InventoryPage ?filter=low_stock when 2 out + 1 low exist", async () => {
    const signalVariants = [
      { variant_id: "v-o1", product_id: "p-o1", product_title: "Out 1", variant_sku: "O1", available_quantity: 0, threshold: 5, status: "out" as const },
      { variant_id: "v-o2", product_id: "p-o2", product_title: "Out 2", variant_sku: "O2", available_quantity: 0, threshold: 5, status: "out" as const },
      { variant_id: "v-l1", product_id: "p-l1", product_title: "Low 1", variant_sku: "L1", available_quantity: 2, threshold: 5, status: "low" as const },
    ];
    const tileCount = lowStockOnlyCount(
      { low_stock_count: 3, out_of_stock_count: 2, dead_stock_count: 0, reorder_suggestions_count: 0 },
      signalVariants,
    );
    expect(tileCount).toBe(1);

    const tileLoc = memoryLocation({ path: "/admin" });
    const { container } = render(
      React.createElement(Router, {
        hook: tileLoc.hook,
        children: React.createElement(TodayTiles, {
          today: { revenue: 10, till: { sales: 1 }, online: { orders: 0 } },
          yesterday: { revenue: 5, till: { sales: 1 }, online: { orders: 0 } },
          loading: false,
          failed: false,
          lowStockCount: tileCount,
        }),
      }),
    );
    const tileLink = container.querySelector('a[href="/admin/inventory?filter=low_stock"]');
    expect(tileLink?.textContent).toContain("1");
    cleanup();

    mocks.supabaseRows.products = [
      { id: "p-o1", slug: "o1", sku: "O1", price: 10, brand: null, product_translations: [{ lang_code: "en", title: "Out 1" }], product_images: [], product_categories: [] },
      { id: "p-o2", slug: "o2", sku: "O2", price: 10, brand: null, product_translations: [{ lang_code: "en", title: "Out 2" }], product_images: [], product_categories: [] },
      { id: "p-l1", slug: "l1", sku: "L1", price: 10, brand: null, product_translations: [{ lang_code: "en", title: "Low 1" }], product_images: [], product_categories: [] },
    ];
    mocks.adminFetchSpy
      .mockResolvedValueOnce(jsonRes({
        rows: [
          { product_id: "p-o1", on_hand: 0, reserved_quantity: 0, available_quantity: 0, deficit_quantity: 0 },
          { product_id: "p-o2", on_hand: 0, reserved_quantity: 0, available_quantity: 0, deficit_quantity: 0 },
          { product_id: "p-l1", on_hand: 2, reserved_quantity: 0, available_quantity: 2, deficit_quantity: 0 },
        ],
      }))
      .mockResolvedValueOnce(jsonRes({ variants: signalVariants }));

    const invLoc = memoryLocation({ path: "/admin/inventory", searchPath: "filter=low_stock" });
    render(React.createElement(Router, { hook: invLoc.hook, searchHook: invLoc.searchHook, children: React.createElement(AdminInventoryPage) }));
    await screen.findByText("Low 1");
    expect(screen.queryByText("Out 1")).toBeNull();
    expect(screen.queryByText("Out 2")).toBeNull();
  });
});
