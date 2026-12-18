// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import React from "react";
import { render, fireEvent, waitFor, screen, cleanup } from "@testing-library/react";

const mocks = vi.hoisted(() => ({
  adminFetchSpy: vi.fn(),
  adminJsonSpy: vi.fn(),
  navigateSpy: vi.fn(),
  roleState: { role: "admin" as "admin" | "staff" | null, isAdmin: true, isStaff: false, loading: false },
  csvCapture: { columns: [] as Array<{ header: string; key: unknown }>, data: [] as Array<Record<string, unknown>> },
  supabaseRows: {
    products: [] as Array<Record<string, unknown>>,
    categories: [] as Array<Record<string, unknown>>,
  },
}));

vi.mock("wouter", () => ({
  Link: ({ href, children, className }: { href: string; children: React.ReactNode; className?: string }) =>
    React.createElement("a", { href, className }, children),
  useLocation: () => ["/admin/inventory", mocks.navigateSpy],
  useSearch: () => "",
}));
vi.mock("@/lib/admin-fetch", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/admin-fetch")>()),
  adminFetch: mocks.adminFetchSpy,
  adminJson: mocks.adminJsonSpy,
}));
vi.mock("@/lib/api", () => ({ apiUrl: (p: string) => `/api${p}` }));
vi.mock("@/lib/i18n/context", () => ({ useI18n: () => ({ t: (k: string) => k, locale: "en" }) }));
vi.mock("@/lib/hooks/useAdminRole", () => ({ useAdminRole: () => mocks.roleState }));
vi.mock("@/components/admin/ProductImagePanel", () => ({ ProductImagePanel: () => null }));
vi.mock("@/components/admin/CreateDepositModal", () => ({ CreateDepositModal: () => null }));
vi.mock("@/components/admin/CategoryFilter", () => ({ CategoryFilter: () => null }));
vi.mock("@/components/admin/SearchInput", () => ({ SearchInput: () => null }));
vi.mock("@/components/admin/SortableHeader", () => ({ SortableHeader: ({ label }: { label: string }) => React.createElement("th", null, label) }));
vi.mock("@/components/admin/StockCell", () => ({ StockCell: ({ stock }: { stock: number }) => React.createElement("span", null, stock) }));
vi.mock("@/components/admin/CSVExportButton", () => ({
  CSVExportButton: ({ data, columns }: { data: Array<Record<string, unknown>>; columns: Array<{ header: string; key: unknown }> }) => {
    mocks.csvCapture = { data, columns };
    return React.createElement("button", { type: "button" }, "Export CSV");
  },
}));
vi.mock("@/lib/supabase/client", () => ({
  createClient: () => ({
    from: (table: string) => {
      if (table === "categories") {
        return { select: () => ({ order: async () => ({ data: mocks.supabaseRows.categories, error: null }) }) };
      }
      if (table === "products") {
        return { select: () => ({ order: async () => ({ data: mocks.supabaseRows.products, error: null }) }) };
      }
      return { select: () => ({ eq: () => ({ single: async () => ({ data: null, error: null }), order: async () => ({ data: [], error: null }) }) }) };
    },
  }),
}));
import ProductFormPage from "@/pages/admin/ProductFormPage";
import { ProductVariantManager } from "@/components/admin/ProductVariantManager";
import AdminInventoryPage from "@/pages/admin/InventoryPage";

const jsonRes = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

beforeEach(() => {
  vi.clearAllMocks();
  mocks.roleState = { role: "admin", isAdmin: true, isStaff: false, loading: false };
  mocks.supabaseRows = { products: [], categories: [] };
});
afterEach(() => cleanup());

describe("CAT-027, CAT-014 & CAT-023", () => {
  it("CAT-027: ProductFormPage suggests active brands via datalist and ignores inactive ones", async () => {
    mocks.adminFetchSpy.mockResolvedValueOnce(jsonRes([
      { name: "Bosch", is_active: true },
      { name: "RetiredBrand", is_active: false },
    ]));
    const { container } = render(React.createElement(ProductFormPage));
    await waitFor(() => {
      const options = Array.from(container.querySelectorAll("datalist option")).map((o) => o.getAttribute("value"));
      expect(options).toEqual(["Bosch"]);
    });
    const brandInput = screen.getByLabelText("Admin.ProductForm.labelBrand");
    expect(brandInput.getAttribute("list")).toBe(container.querySelector("datalist")?.id);
  });

  it("CAT-014 UI: ProductVariantManager supports inline variant edit and surfaces server errors", async () => {
    mocks.adminFetchSpy
      .mockResolvedValueOnce(jsonRes({
        variants: [{ id: "v-1", sku: "OLD-SKU", barcode: "111", price: 15, cost_price: 8, on_hand: 4, unit_of_measure: "pcs", track_stock: true, low_stock_threshold: 3, is_default: true, sort_order: 0 }],
      }))
      .mockResolvedValueOnce(jsonRes({ error: "duplicate barcode" }, 409));

    render(React.createElement(ProductVariantManager, { productId: "p-1", userRole: "admin" }));
    await screen.findByText("OLD-SKU");
    fireEvent.click(screen.getByRole("button", { name: /Admin.Common.edit/ }));
    fireEvent.change(screen.getByLabelText("Admin.Variants.sku"), { target: { value: "NEW-SKU" } });
    fireEvent.click(screen.getByRole("button", { name: /Admin.Variants.saveVariant/ }));
    expect((await screen.findByRole("alert")).textContent).toContain("duplicate barcode");
    expect((screen.getByLabelText("Admin.Variants.sku") as HTMLInputElement).value).toBe("NEW-SKU");
  });

  it("CAT-023: InventoryPage keeps Out/Low/Healthy disjoint, excludes status=out from Low, and maps CSV categories", async () => {
    mocks.supabaseRows.categories = [{ id: "cat-1", slug: "drills", category_translations: [{ lang_code: "en", title: "Power Drills" }] }];
    mocks.supabaseRows.products = [
      { id: "p-out", slug: "s1", sku: "S1", price: 10, brand: null, product_translations: [{ lang_code: "en", title: "Zero Item" }], product_images: [], product_categories: [{ category_id: "cat-1" }] },
      { id: "p-low", slug: "s2", sku: "S2", price: 10, brand: null, product_translations: [{ lang_code: "en", title: "Low Item" }], product_images: [], product_categories: [] },
      { id: "p-mid", slug: "s3", sku: "S3", price: 10, brand: null, product_translations: [{ lang_code: "en", title: "Healthy Six" }], product_images: [], product_categories: [{ category_id: "cat-1" }] },
    ];
    mocks.adminFetchSpy
      .mockResolvedValueOnce(jsonRes({
        rows: [
          { product_id: "p-out", on_hand: 0, reserved_quantity: 0, available_quantity: 0, deficit_quantity: 0 },
          { product_id: "p-low", on_hand: 2, reserved_quantity: 0, available_quantity: 2, deficit_quantity: 0 },
          { product_id: "p-mid", on_hand: 6, reserved_quantity: 0, available_quantity: 6, deficit_quantity: 0 },
        ],
      }))
      .mockResolvedValueOnce(jsonRes({
        variants: [
          { product_id: "p-out", status: "out" },
          { product_id: "p-low", status: "low" },
        ],
      }));

    render(React.createElement(AdminInventoryPage));
    await screen.findByText("Healthy Six");
    const catCol = mocks.csvCapture.columns.find((c) => c.header === "Admin.Categories.title");
    expect(typeof catCol?.key).toBe("function");
    const outRow = mocks.csvCapture.data.find((r) => r.id === "p-out")!;
    expect((catCol!.key as (r: Record<string, unknown>) => string)(outRow)).toBe("Power Drills");

    const summary = screen.getByTestId("inventory-summary");
    expect(summary.textContent).toContain("1");
    expect(screen.getAllByText("1").length).toBeGreaterThanOrEqual(3);
    fireEvent.click(screen.getByRole("button", { name: /^Admin\.Inventory\.filterLowStock/ }));
    expect(screen.queryByText("Zero Item")).toBeNull();
    expect(screen.getByText("Low Item")).toBeTruthy();
  });
});
