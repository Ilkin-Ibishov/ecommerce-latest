// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import React from "react";
import { render, screen, fireEvent, waitFor, cleanup } from "@testing-library/react";

const mocks = vi.hoisted(() => ({
  adminJson: vi.fn(),
  scanBarcode: vi.fn(),
  setLocation: vi.fn(),
  isAdmin: true,
  userId: "user-staff-1",
}));

vi.mock("@/lib/admin-fetch", () => ({ adminJson: mocks.adminJson }));
vi.mock("@/lib/api", () => ({ apiUrl: (p: string) => `/api${p}` }));
vi.mock("@/lib/i18n/context");
vi.mock("@/lib/hooks/useAdminRole", async () => { const { adminRoleFor } = await import("./helpers/admin-role"); return { useAdminRole: () => adminRoleFor(mocks.isAdmin ? "admin" : "staff") }; });
vi.mock("@/lib/barcode-scan", () => ({ scanBarcode: mocks.scanBarcode }));
vi.mock("@/lib/supabase/client", () => ({
  createClient: () => ({
    auth: { getUser: async () => ({ data: { user: { id: mocks.userId } } }) },
    from: () => ({ select: () => Promise.resolve({ data: [] }) }),
  }),
}));
vi.mock("wouter", () => ({
  Link: ({ children, href }: { children: React.ReactNode; href: string }) => React.createElement("a", { href }, children),
  useLocation: () => ["/admin", mocks.setLocation],
  useRoute: () => [true, { id: "id-1" }],
  useSearch: () => "",
}));

import MarginReportPage, { formatShopDateInput, buildMarginDateBounds, type MarginReportResponse } from "@/pages/admin/MarginReportPage";
import ReceiptsPage from "@/pages/admin/ReceiptsPage";
import ReceiptDetailPage from "@/pages/admin/ReceiptDetailPage";
import StocktakesPage from "@/pages/admin/StocktakesPage";
import SuppliersPage from "@/pages/admin/SuppliersPage";
import ReorderPage from "@/pages/admin/ReorderPage";
import StocktakeCountPage from "@/pages/admin/StocktakeCountPage";
import { StocktakeRecentLines } from "@/components/admin/StocktakeRecentLines";
import { ReceiptScannerBar } from "@/components/admin/ReceiptScannerBar";

const h = React.createElement;
function makeMarginRes(revenue: number): MarginReportResponse {
  return { start_date: "", end_date: "", total_revenue: revenue, total_cogs: 10, total_gross_margin: revenue - 10, total_margin_percent: 50, total_units_sold: 1, total_unpriced_units: 0, unpriced_units_out: 0, variants: [], categories: [], best_contributors: [], worst_contributors: [] };
}

beforeEach(() => { vi.clearAllMocks(); mocks.isAdmin = true; mocks.userId = "user-staff-1"; });
afterEach(() => cleanup());

describe("STK-009: Margin report shop timezone boundaries", () => {
  it("formats Baku local date at 02:00 (+04:00) and computes UTC+4 bounds inclusive of 01:30 sales", () => {
    expect(formatShopDateInput(new Date("2026-12-04T22:00:00.000Z"))).toBe("2026-12-05");
    const day5 = buildMarginDateBounds("2026-12-05", "2026-12-05");
    const day4 = buildMarginDateBounds("2026-12-04", "2026-12-04");
    expect(day5.startIso).toBe("2026-12-04T20:00:00.000Z");
    expect(day5.endIso).toBe("2026-12-05T20:00:00.000Z");
    const sale0130Baku = "2026-12-04T21:30:00.000Z";
    expect(sale0130Baku >= day5.startIso && sale0130Baku < day5.endIso).toBe(true);
    expect(sale0130Baku >= day4.startIso && sale0130Baku < day4.endIso).toBe(false);
    expect(buildMarginDateBounds("2026-12-10", "2026-12-05")).toMatchObject({ from: "2026-12-05", to: "2026-12-10" });
  });
});

describe("STK-010: Error alerts and MarginReportPage fetch race", () => {
  it("ignores stale margin responses when applying filters rapidly", async () => {
    let resolveSlow!: (v: MarginReportResponse) => void;
    const slow = new Promise<MarginReportResponse>((res) => { resolveSlow = res; });
    mocks.adminJson.mockResolvedValueOnce(makeMarginRes(100)).mockReturnValueOnce(slow).mockResolvedValueOnce(makeMarginRes(555));
    render(h(MarginReportPage));
    await waitFor(() => expect(screen.getByText("100.00 AZN")).toBeTruthy());
    const applyBtn = screen.getByRole("button", { name: "Admin.Margins.apply" });
    fireEvent.change(screen.getByLabelText("Admin.Margins.from"), { target: { value: "2026-12-01" } });
    fireEvent.click(applyBtn);
    fireEvent.change(screen.getByLabelText("Admin.Margins.from"), { target: { value: "2026-12-03" } });
    fireEvent.click(applyBtn);
    await waitFor(() => expect(screen.getByText("555.00 AZN")).toBeTruthy());
    resolveSlow(makeMarginRes(999));
    await new Promise((r) => setTimeout(r, 15));
    expect(screen.queryByText("999.00 AZN")).toBeNull();
    expect(screen.getByText("555.00 AZN")).toBeTruthy();
  });

  it("renders role=alert instead of empty state when list/detail endpoints fail", async () => {
    // The receipt pages say it in the store's language; the others still show the error's own text.
    for (const [Comp, emptyKey, says = "HTTP 500"] of [[ReceiptsPage, "Admin.Receipts.empty", "Admin.Receipts.listFailed"], [ReceiptDetailPage, "Admin.Receipts.empty", "Admin.Receipts.loadFailed"], [StocktakesPage, "Admin.Stocktakes.empty"], [SuppliersPage, "Admin.Suppliers.empty"], [ReorderPage, "Admin.Reorder.emptyState"], [StocktakeCountPage, "Stocktake not found"]] as const) {
      mocks.adminJson.mockRejectedValueOnce(new Error("HTTP 500"));
      render(h(Comp, { id: "id-1" }));
      await waitFor(() => expect(screen.getByRole("alert").textContent).toContain(says));
      expect(screen.queryByText(emptyKey)).toBeNull();
      cleanup();
    }
    expect(mocks.setLocation).not.toHaveBeenCalled();
  });
});

describe("STK-013 & STK-014: Stocktake counting locks, recount safety, and blind lines", () => {
  it("prevents double-submit, preserves line during recount until saved, and keeps unknown barcode", async () => {
    let resolvePost!: (v: unknown) => void;
    mocks.adminJson
      .mockResolvedValueOnce({ stocktake: { id: "st-1", stocktake_number: "ST-1", title: "Audit", status: "draft" }, lines: [{ id: "l-old", stocktake_id: "st-1", variant_id: "v-1", counter_id: "user-staff-1", counted_quantity: 4, location_note: "Shelf A", sku: "SKU-1", product_title: "Tea", counter_name: "Ali", created_at: "", updated_at: "" }] })
      .mockReturnValueOnce(new Promise((res) => { resolvePost = res; }))
      .mockResolvedValueOnce({ success: true });
    mocks.scanBarcode.mockResolvedValueOnce([]);
    render(h(StocktakeCountPage, { id: "st-1" }));
    await waitFor(() => expect(screen.getByText("Tea")).toBeTruthy());
    const input = screen.getByPlaceholderText("Admin.Stocktakes.scanPlaceholder") as HTMLInputElement;
    fireEvent.change(input, { target: { value: "MISSING-99" } });
    fireEvent.submit(input.closest("form")!);
    await waitFor(() => expect(screen.getByText(/Admin.Stocktakes.itemNotFound/)).toBeTruthy());
    expect(input.value).toBe("MISSING-99");
    fireEvent.click(screen.getByRole("button", { name: "Admin.Stocktakes.recount Tea" }));
    expect(screen.getByText("4")).toBeTruthy();
    const saveBtn = screen.getByRole("button", { name: /Admin.Stocktakes.saveCount/ }) as HTMLButtonElement;
    fireEvent.click(saveBtn);
    fireEvent.click(saveBtn);
    expect(saveBtn.disabled).toBe(true);
    expect(mocks.adminJson.mock.calls.filter((c) => c[1]?.method === "POST")).toHaveLength(1);
    resolvePost({ id: "l-new", stocktake_id: "st-1", variant_id: "v-1", counter_id: "user-staff-1", counted_quantity: 6, location_note: "Shelf A", sku: "SKU-1", product_title: "Tea", counter_name: "Ali", created_at: "", updated_at: "" });
    await waitFor(() => expect(mocks.adminJson).toHaveBeenCalledWith("/api/admin/stocktakes/st-1/lines/l-old", { method: "DELETE" }));
  });

  it("hides Fix/Recount on foreign lines for staff", () => {
    render(h(StocktakeRecentLines, {
      currentUserId: "u-1", editsAll: false,
      lines: [{ id: "l1", counter_id: "u-1", sku: "S1", product_title: "Mine", counted_quantity: 3 }, { id: "l2", counter_id: "u-2", sku: "S2", product_title: "Theirs", counted_quantity: 9 }],
      onFixTypo: vi.fn(), onRecount: vi.fn(),
    }));
    expect(screen.queryByRole("button", { name: "Admin.Stocktakes.fixTypo Mine" })).not.toBeNull();
    expect(screen.queryByRole("button", { name: "Admin.Stocktakes.fixTypo Theirs" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Admin.Stocktakes.recount Theirs" })).toBeNull();
  });
});

describe("STK-016: ReceiptScannerBar resets cost & quantity and guards a double click on a match", () => {
  it("resets unitCost and quantity after scan add and deduplicates rapid clicks on a match", async () => {
    const onAddLine = vi.fn().mockImplementation(() => new Promise((r) => setTimeout(() => r({}), 20)));
    const found = (id: string, title: string) => ({ variant_id: id, sku: id, title, image: null, options: [], price: 10, on_hand: 5, pack_quantity: 1 });
    mocks.adminJson
      .mockResolvedValueOnce({ matched_by: "barcode", items: [found("v-1", "Item 1")] })
      .mockResolvedValueOnce({ matched_by: "search", items: [found("v-2", "Item 2A"), found("v-3", "Item 2B")] });
    render(h(ReceiptScannerBar, { seesCost: true, canLookup: true, nextSortOrder: 1, onAddLine, onRefresh: async () => {}, onPendingChange: vi.fn() }));
    const barcodeInput = screen.getByPlaceholderText("Admin.Receipts.scanBarcode") as HTMLInputElement;
    const qtyInput = screen.getByTitle("Admin.Receipts.quantity") as HTMLInputElement;
    const costInput = screen.getByPlaceholderText("Admin.Receipts.unitCost") as HTMLInputElement;
    fireEvent.change(barcodeInput, { target: { value: "111" } });
    fireEvent.change(qtyInput, { target: { value: "5" } });
    fireEvent.change(costInput, { target: { value: "12.50" } });
    fireEvent.submit(barcodeInput.closest("form")!);
    await waitFor(() => expect(onAddLine).toHaveBeenCalledWith("v-1", 5, 12.5, 1, expect.any(String)));
    await waitFor(() => { expect(qtyInput.value).toBe("1"); expect(costInput.value).toBe(""); expect(barcodeInput.value).toBe(""); });
    fireEvent.change(barcodeInput, { target: { value: "222" } });
    fireEvent.submit(barcodeInput.closest("form")!);
    const pickBtn = await screen.findByText("Item 2A");
    fireEvent.click(pickBtn);
    fireEvent.click(pickBtn);
    await waitFor(() => expect(onAddLine).toHaveBeenCalledTimes(2));
    expect(onAddLine).toHaveBeenLastCalledWith("v-2", 1, undefined, 2, expect.any(String));
    // #355: let the pending add finish before the test environment is torn down.
    await waitFor(() => expect(screen.queryByText("Admin.Receipts.adding")).toBeNull());
  });
});
