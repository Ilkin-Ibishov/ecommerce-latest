// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import React from "react";
import { render, screen, fireEvent, waitFor, cleanup } from "@testing-library/react";
import SuppliersPage from "@/pages/admin/SuppliersPage";
import { SupplierModal } from "@/components/admin/SupplierModal";
import StocktakeVariancePage from "@/pages/admin/StocktakeVariancePage";
import StocktakesPage from "@/pages/admin/StocktakesPage";

const mocks = vi.hoisted(() => ({
  adminJson: vi.fn(),
  setLocation: vi.fn(),
  isAdmin: true,
}));

vi.mock("@/lib/admin-fetch", () => ({ adminJson: mocks.adminJson }));
vi.mock("@/lib/api", () => ({ apiUrl: (p: string) => `/api${p}` }));
vi.mock("@/lib/i18n/context", () => ({ useI18n: () => ({ t: (k: string) => (k === "Admin.Stocktakes.postConfirmUnvalued" ? "{count} counted item(s) have no opening cost" : k), locale: "en" }) }));
vi.mock("@/lib/hooks/useAdminRole", async () => { const { adminRoleFor } = await import("./helpers/admin-role"); return { useAdminRole: () => adminRoleFor(mocks.isAdmin ? "admin" : "staff") }; });
vi.mock("wouter", () => ({
  Link: ({ children, href }: { children: React.ReactNode; href: string }) =>
    React.createElement("a", { href }, children),
  useLocation: () => ["/admin/suppliers", mocks.setLocation],
  useSearch: () => "",
}));

beforeEach(() => {
  vi.clearAllMocks();
  mocks.isAdmin = true;
});
afterEach(() => cleanup());

describe("STK-007 / STK-005 / STK-006: Suppliers & Stocktakes UI contracts", () => {
  it("STK-007: SuppliersPage reads bare array, displays contact_info & notes, and filters by contact_info", async () => {
    mocks.adminJson.mockResolvedValueOnce([
      { id: "s1", name: "Caspian Import", contact_info: "+994501110000", notes: "Net 15", is_active: true },
      { id: "s2", name: "Absheron Supply", contact_info: "+994552220000", notes: null, is_active: true },
    ]);

    render(React.createElement(SuppliersPage));
    expect(await screen.findByText("Caspian Import")).toBeTruthy();
    expect(screen.getByText("+994501110000")).toBeTruthy();
    expect(screen.getByText("Net 15")).toBeTruthy();

    mocks.adminJson.mockResolvedValueOnce([
      { id: "s2", name: "Absheron Supply", contact_info: "+994552220000", notes: null, is_active: true },
    ]);
    const searchInput = screen.getByRole("searchbox") as HTMLInputElement;
    fireEvent.change(searchInput, { target: { value: "55222" } });
    await waitFor(() => expect(screen.queryByText("Caspian Import")).toBeNull());
    expect(screen.getByText("Absheron Supply")).toBeTruthy();
  });

  it("STK-007: SupplierModal submits only schema fields (name, contact_info, notes, is_active)", async () => {
    const onSaved = vi.fn();
    const onClose = vi.fn();
    mocks.adminJson.mockResolvedValueOnce({ id: "s-new" });

    render(React.createElement(SupplierModal, { open: true, supplier: null, onClose, onSaved }));

    const nameInput = document.querySelector('input[name="name"]') as HTMLInputElement;
    const contactInput = document.querySelector('input[name="contact_info"]') as HTMLInputElement;
    const notesInput = document.querySelector('textarea[name="notes"]') as HTMLTextAreaElement;

    fireEvent.change(nameInput, { target: { value: "Silk Road" } });
    fireEvent.change(contactInput, { target: { value: "Ali +994503334455" } });
    fireEvent.change(notesInput, { target: { value: "Tuesdays only" } });
    fireEvent.submit(nameInput.closest("form") as HTMLFormElement);

    await waitFor(() => expect(onSaved).toHaveBeenCalled());
    const call = mocks.adminJson.mock.calls[0];
    expect(call[0]).toBe("/api/admin/suppliers");
    const sent = JSON.parse(call[1].body as string);
    expect(sent).toEqual({
      name: "Silk Road",
      contact_info: "Ali +994503334455",
      notes: "Tuesdays only",
      is_active: true,
    });
  });

  it("STK-005: StocktakeVariancePage saves opening costs and warns with exact unvalued count on Post", async () => {
    const varianceData = {
      stocktake: { id: "st-open", stocktake_number: "ST-001", title: "Go-Live", status: "draft", is_opening_count: true, posting_date: null, notes: null },
      items: [
        { variant_id: "v1", sku: "SKU-1", product_title: "Mug", category_name: null, scan_count: 1, resolution_status: "single", counted_quantity: 10, snapshot_on_hand: 0, current_on_hand: 0, variance_quantity: 10, unit_cost: 0, opening_unit_cost: null, variance_value: 0, is_unvalued: true, has_interleaved_movements: false, contributing_lines: [] },
        { variant_id: "v2", sku: "SKU-2", product_title: "Plate", category_name: null, scan_count: 1, resolution_status: "single", counted_quantity: 5, snapshot_on_hand: 0, current_on_hand: 0, variance_quantity: 5, unit_cost: 0, opening_unit_cost: null, variance_value: 0, is_unvalued: true, has_interleaved_movements: false, contributing_lines: [] },
      ],
      summary: { shrinkage_value: 0, unvalued_shrinkage_units: 0, total_items_counted: 2, discrepant_items_count: 2, uncounted_variants_count: 0, unresolved_conflicts_count: 0 },
    };

    const afterSave = {
      ...varianceData,
      items: [
        { ...varianceData.items[0], opening_unit_cost: 4.5, unit_cost: 4.5, is_unvalued: false },
        varianceData.items[1],
      ],
    };

    mocks.adminJson
      .mockResolvedValueOnce(varianceData)
      .mockResolvedValueOnce({ success: true, count: 1 })
      .mockResolvedValueOnce(afterSave)
      .mockResolvedValueOnce({ success: true });

    render(React.createElement(StocktakeVariancePage, { id: "st-open" }));
    expect(await screen.findByText("Mug")).toBeTruthy();

    const mugInput = screen.getByLabelText("Admin.Receipts.unitCost Mug") as HTMLInputElement;
    fireEvent.change(mugInput, { target: { value: "4.5" } });

    const saveBtns = screen.getAllByRole("button", { name: /Admin\.Common\.save/i });
    fireEvent.click(saveBtns[0]);

    await waitFor(() => {
      expect(mocks.adminJson).toHaveBeenCalledWith("/api/admin/stocktakes/st-open/opening-costs", {
        method: "POST",
        body: JSON.stringify({ costs: [{ variant_id: "v1", opening_unit_cost: 4.5 }] }),
      });
    });

    // 1 item still missing opening cost -> Post confirmation names "1 counted item(s)"
    const postBtn = await screen.findByRole("button", { name: /Admin\.Stocktakes\.postStocktake/i });
    fireEvent.click(postBtn);
    expect(await screen.findByText(/1 counted item\(s\) have no opening cost/i)).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Admin.Common.confirm" }));
    await waitFor(() => {
      expect(mocks.adminJson).toHaveBeenCalledWith("/api/admin/stocktakes/st-open/post", { method: "POST" });
    });
  });

  it("STK-006: StocktakesPage allows owner to discard a draft stocktake after confirmation", async () => {
    mocks.adminJson
      .mockResolvedValueOnce({
        stocktakes: [
          { id: "st-draft", stocktake_number: "ST-77", title: "Draft Count", status: "draft", is_opening_count: false, posting_date: null, created_at: "2026-12-01T10:00:00Z", total_lines: 0 },
        ],
      })
      .mockResolvedValueOnce({ success: true })
      .mockResolvedValueOnce({ stocktakes: [] });

    render(React.createElement(StocktakesPage));
    const delBtn = await screen.findByRole("button", { name: /Admin\.Common\.delete ST-77/i });
    fireEvent.click(delBtn);

    fireEvent.click(await screen.findByRole("button", { name: "Admin.Common.delete" }));
    await waitFor(() => {
      expect(mocks.adminJson).toHaveBeenCalledWith("/api/admin/stocktakes/st-draft", { method: "DELETE" });
    });
  });
});
