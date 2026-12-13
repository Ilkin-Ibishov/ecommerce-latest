// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import React from "react";
import { render, fireEvent, waitFor, screen, cleanup } from "@testing-library/react";

const mocks = vi.hoisted(() => ({
  adminFetchSpy: vi.fn(), adminJsonSpy: vi.fn(), navigateSpy: vi.fn(), mockAdmin: null as unknown,
  roleState: { role: "admin" as "admin" | "staff" | null, isAdmin: true, isStaff: false, loading: false },
  supabaseData: { categories: [] as unknown[], categoriesError: null as { message: string } | null, product: null as Record<string, unknown> | null },
  listResult: { rows: [] as unknown[], count: 0, loading: false, error: null as Error | null, page: 1, pageSize: 30, search: "", searchInput: "", setSearchInput: vi.fn(), setPage: vi.fn(), totalPages: 1, refetch: vi.fn() },
}));

vi.mock("wouter", () => ({
  Link: ({ href, children, className }: { href: string; children: React.ReactNode; className?: string }) => React.createElement("a", { href, className }, children),
  useLocation: () => ["/admin/products", mocks.navigateSpy],
  useSearch: () => "",
}));
vi.mock("@/lib/admin-fetch", async (importOriginal) => ({ ...(await importOriginal<typeof import("@/lib/admin-fetch")>()), adminFetch: mocks.adminFetchSpy, adminJson: mocks.adminJsonSpy }));
vi.mock("@/lib/api", () => ({ apiUrl: (p: string) => `/api${p}` }));
vi.mock("@/lib/i18n/context", () => ({ useI18n: () => ({ t: (k: string) => k, locale: "en" }) }));
vi.mock("@/lib/hooks/useAdminRole", () => ({ useAdminRole: () => mocks.roleState }));
vi.mock("@/lib/hooks/useAdminList", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/hooks/useAdminList")>()),
  useAdminList: () => mocks.listResult,
}));
vi.mock("@/components/admin/ProductImagePanel", () => ({ ProductImagePanel: () => null }));
vi.mock("@/components/admin/ProductVariantManager", () => ({ ProductVariantManager: () => null }));
vi.mock("@/components/admin/CreateDepositModal", () => ({ CreateDepositModal: () => null }));
vi.mock("@/components/admin/CategoryFilter", () => ({ CategoryFilter: () => null }));
vi.mock("@/components/admin/counter/LookupBox", () => ({ LookupBox: () => null }));
vi.mock("@/components/admin/counter/VariantPicker", () => ({ VariantPicker: () => null }));
vi.mock("@/lib/supabase/client", () => ({
  createClient: () => ({
    from: (table: string) => {
      if (table === "categories") {
        return { select: () => ({ is: () => ({ order: async () => ({ data: mocks.supabaseData.categories, error: mocks.supabaseData.categoriesError }) }), order: async () => ({ data: mocks.supabaseData.categories, error: null }) }) };
      }
      if (table === "products") {
        return { select: () => ({ eq: () => ({ single: async () => ({ data: mocks.supabaseData.product, error: null }) }), order: async () => ({ data: [mocks.supabaseData.product].filter(Boolean), error: null }) }) };
      }
      return { select: () => ({ eq: () => ({ order: async () => ({ data: [], error: null }) }) }) };
    },
  }),
}));
vi.mock("../../../api-server/src/middlewares/requireAdmin", () => ({
  requireAdmin: (req: Record<string, unknown>, _res: unknown, next: () => void) => { req.admin = mocks.mockAdmin; req.user = { id: "admin-1" }; next(); },
}));
vi.mock("../../../api-server/src/middlewares/enforceQuota", () => ({ enforceQuota: () => (_req: unknown, _res: unknown, next: () => void) => next() }));
vi.mock("../../../api-server/src/lib/audit", () => ({ writeAudit: vi.fn() }));
vi.mock("../../../api-server/src/lib/rpc", () => ({ setProductStockSafe: vi.fn() }));

import AdminCategoriesPage from "@/pages/admin/CategoriesPage";
import BrandsPage from "@/pages/admin/BrandsPage";
import BundlesPage from "@/pages/admin/BundlesPage";
import AdminInventoryPage from "@/pages/admin/InventoryPage";
import ProductFormPage from "@/pages/admin/ProductFormPage";
import { BulkPriceModal } from "@/components/admin/BulkPriceModal";
import { AdminApiError } from "@/lib/admin-fetch";
import productsRouter from "../../../api-server/src/routes/admin/products";
const jsonRes = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
async function invokeProductsPost(body: unknown) {
  const stack = (productsRouter as unknown as { stack: Array<{ route?: { path: string; methods: Record<string, boolean>; stack: Array<{ handle: (req: unknown, res: unknown, next: (e?: unknown) => void) => unknown }> } }> }).stack;
  const layer = stack.find((l) => l.route?.path === "/admin/products" && l.route.methods.post);
  if (!layer?.route) throw new Error("POST /admin/products missing");
  let status = 200; let respBody: unknown; let sent = false;
  const res = { status(c: number) { status = c; return this; }, json(b: unknown) { respBody = b; sent = true; return this; } };
  const req = { method: "POST", params: {}, query: {}, body, headers: {}, log: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } };
  for (const h of layer.route.stack) { if (sent) break; let next = false; await h.handle(req, res, () => { next = true; }); if (!next && !sent) break; }
  return { status, body: respBody };
}
beforeEach(() => { vi.clearAllMocks(); mocks.roleState = { role: "admin", isAdmin: true, isStaff: false, loading: false }; mocks.supabaseData = { categories: [], categoriesError: null, product: null }; mocks.listResult.error = null; mocks.listResult.rows = []; });
afterEach(() => cleanup());

describe("Wave 2C Medium CAT fixes", () => {
  it("CAT-011: CategoriesPage keeps form open with error on duplicate slug and shows Brands/Bundles errors", async () => {
    mocks.adminJsonSpy.mockRejectedValueOnce(new Error("conflict"));
    render(React.createElement(AdminCategoriesPage));
    await screen.findByText("Admin.Categories.title");
    fireEvent.click(screen.getByRole("button", { name: /Admin\.Categories\.newCategory/ }));
    const inputs = screen.getAllByRole("textbox");
    fireEvent.change(inputs[0], { target: { value: "phones" } });
    fireEvent.change(inputs[2], { target: { value: "Phones" } });
    fireEvent.click(screen.getByRole("button", { name: "Admin.Common.save" }));
    expect((await screen.findByRole("alert")).textContent).toContain("conflict");
    expect((screen.getAllByRole("textbox")[0] as HTMLInputElement).value).toBe("phones");
    cleanup();

    mocks.listResult.error = new Error("Brands failed");
    mocks.adminFetchSpy.mockResolvedValue(jsonRes([]));
    render(React.createElement(BrandsPage));
    expect((await screen.findByRole("alert")).textContent).toContain("Brands failed");
    cleanup();

    // BundlesPage now loads through useAdminList (round B pagination), so its load error comes from the list hook.
    mocks.listResult.error = new Error("Bundles load error");
    render(React.createElement(BundlesPage));
    expect((await screen.findByRole("alert")).textContent).toContain("Bundles load error");
    cleanup();

    mocks.adminFetchSpy.mockResolvedValueOnce(jsonRes({ error: "Availability unavailable" }, 500));
    render(React.createElement(AdminInventoryPage));
    expect((await screen.findByRole("alert")).textContent).toContain("Availability unavailable");
  });

  it("CAT-013: InventoryPage hides edit links and makes stock read-only for staff", async () => {
    mocks.roleState = { role: "staff", isAdmin: false, isStaff: true, loading: false };
    mocks.supabaseData.product = { id: "p-1", slug: "lamp", sku: "L1", price: 30, brand: null, product_translations: [{ lang_code: "az", title: "Desk Lamp" }], product_images: [], product_categories: [] };
    mocks.adminFetchSpy
      .mockResolvedValueOnce(jsonRes({ rows: [{ product_id: "p-1", on_hand: 7, reserved_quantity: 1, available_quantity: 6, deficit_quantity: 0 }] }))
      .mockResolvedValueOnce(jsonRes({ variants: [] }));
    render(React.createElement(AdminInventoryPage));
    await screen.findByText("Desk Lamp");
    expect(screen.queryByRole("link", { name: "Desk Lamp" })).toBeNull();
    expect(screen.queryByRole("button", { name: "7" })).toBeNull();
    expect(screen.getByText("7")).toBeTruthy();
  });

  it("S12b: ProductFormPage with no categories links to the Categories page and blocks the save", async () => {
    render(React.createElement(ProductFormPage));
    expect((await screen.findByRole("link", { name: "Admin.ProductForm.addCategory" })).getAttribute("href")).toBe("/admin/categories");
    fireEvent.change(screen.getByLabelText("Admin.ProductForm.labelSlug"), { target: { value: "valid-slug" } });
    fireEvent.change(screen.getByLabelText("Admin.ProductForm.labelTitle"), { target: { value: "Item" } });
    fireEvent.change(screen.getByLabelText("Admin.ProductForm.labelPrice"), { target: { value: "50" } });
    fireEvent.change(screen.getByLabelText(/Cost price \(opening average\)/), { target: { value: "20" } });
    fireEvent.click(screen.getByRole("button", { name: "Admin.ProductForm.saveProduct" }));
    expect((await screen.findAllByText("Admin.ProductForm.categoryRequired")).length).toBeGreaterThan(0);
    expect(mocks.adminJsonSpy).not.toHaveBeenCalled();
  });

  it("CAT-015 & CAT-016: ProductFormPage read-only variant stock, client validation, and API slug/price checks", async () => {
    mocks.supabaseData.product = {
      id: "p-1", slug: "lamp", sku: "L1", price: 50, stock: 99, sort_order: 0, is_featured: false, is_on_sale: false, is_deal_of_day: false, brand: null, original_price: null,
      product_translations: [{ lang_code: "az", title: "Lamp", description: "" }], product_images: [], product_categories: [],
      product_variants: [{ on_hand: 4 }, { on_hand: 6 }],
    };
    render(React.createElement(ProductFormPage, { productId: "p-1" }));
    expect((await screen.findByTestId("product-stock-readonly")).textContent).toBe("10");
    expect(screen.getByRole("link", { name: "Admin.Nav.inventory" }).getAttribute("href")).toBe("/admin/inventory");
    cleanup();

    mocks.supabaseData.categories = [{ id: "c-1", slug: "lamps", parent_id: null, category_translations: [{ lang_code: "az", title: "Lamps" }] }];
    render(React.createElement(ProductFormPage));
    expect(screen.getByLabelText("Opening stock")).toBeTruthy();
    fireEvent.change(screen.getByLabelText("Admin.ProductForm.labelSlug"), { target: { value: "valid-slug" } });
    fireEvent.change(screen.getByLabelText("Admin.ProductForm.labelTitle"), { target: { value: "Item" } });
    fireEvent.click(screen.getByRole("button", { name: "Admin.ProductForm.saveProduct" }));
    expect((await screen.findAllByRole("alert")).some((el) => (el.textContent ?? "").includes("Admin.ProductForm.invalidPrice"))).toBe(true);
    expect(mocks.adminJsonSpy).not.toHaveBeenCalled();

    fireEvent.change(screen.getByLabelText("Admin.ProductForm.labelPrice"), { target: { value: "50" } });
    fireEvent.change(screen.getByLabelText("Admin.ProductForm.labelOriginalPrice"), { target: { value: "40" } });
    fireEvent.click(screen.getByRole("button", { name: "Admin.ProductForm.saveProduct" }));
    expect((await screen.findAllByRole("alert")).some((el) => /greater than the current price/i.test(el.textContent ?? ""))).toBe(true);
    expect(mocks.adminJsonSpy).not.toHaveBeenCalled();

    fireEvent.change(screen.getByLabelText("Admin.ProductForm.labelOriginalPrice"), { target: { value: "" } });
    // S12b: a product needs its one category before it is sent.
    fireEvent.click(screen.getByLabelText("Lamps"));
    // S3: a new product needs its opening cost before it is sent.
    fireEvent.change(screen.getByLabelText(/Cost price \(opening average\)/), { target: { value: "20" } });
    mocks.adminJsonSpy.mockRejectedValueOnce(new AdminApiError("conflict", 409, { code: "products_slug_key" }));
    fireEvent.click(screen.getByRole("button", { name: "Admin.ProductForm.saveProduct" }));
    expect((await screen.findAllByRole("alert")).some((el) => /slug is already in use/i.test(el.textContent ?? ""))).toBe(true);

    const apiBadPrice = await invokeProductsPost({ slug: "valid-slug", price: 20, original_price: 15 });
    expect(apiBadPrice.status).toBe(400);
    mocks.mockAdmin = { rpc: async () => ({ data: null, error: { code: "23505", message: 'duplicate key value violates unique constraint "products_slug_key"' } }) };
    const apiDupSlug = await invokeProductsPost({ slug: "dup-slug", price: 20 });
    expect(apiDupSlug.status).toBe(409);
    expect((apiDupSlug.body as { error: string }).error).toContain("slug is already in use");
  });

  it("CAT-017: BulkPriceModal rejects fixed 0, previews prices, and sets non-compounding original_price + is_on_sale", async () => {
    mocks.adminFetchSpy.mockResolvedValue(jsonRes({ success: true, price: 90 }));
    const onClose = vi.fn();
    render(React.createElement(BulkPriceModal, {
      open: true, onClose, onComplete: vi.fn(),
      selectedProducts: [{ id: "p-1", price: 90, original_price: 100, title: "Item 1" }],
    }));
    fireEvent.click(screen.getByLabelText("Admin.BulkPriceModal.fixedPrice"));
    fireEvent.change(screen.getByRole("spinbutton"), { target: { value: "0" } });
    fireEvent.click(screen.getByRole("button", { name: "Admin.BulkPriceModal.apply" }));
    expect((await screen.findByRole("alert")).textContent).toMatch(/greater than 0/i);

    fireEvent.click(screen.getByLabelText("Admin.BulkPriceModal.percentageDiscount"));
    fireEvent.change(screen.getByRole("spinbutton"), { target: { value: "10" } });
    const preview = await screen.findByTestId("bulk-price-preview");
    expect(preview.textContent).toContain("90.00 AZN");
    fireEvent.click(screen.getByRole("button", { name: "Admin.BulkPriceModal.apply" }));
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
    expect(mocks.adminFetchSpy).toHaveBeenCalledWith(
      "/api/admin/products/p-1/price",
      expect.objectContaining({ method: "PATCH", body: JSON.stringify({ price: 90, original_price: 100, is_on_sale: true }) }),
    );
  });
});
