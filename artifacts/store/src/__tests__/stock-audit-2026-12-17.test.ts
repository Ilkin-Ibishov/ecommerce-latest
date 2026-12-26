// @vitest-environment jsdom
// Owner's stock check of 2026-12-17: list total, name/SKU search, blind picker, save toast, audit labels, texts.
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import React from "react";
import { render, fireEvent, waitFor, screen, cleanup } from "@testing-library/react";

const mocks = vi.hoisted(() => ({ adminFetch: vi.fn(), adminJson: vi.fn(), toast: vi.fn() }));
vi.mock("@/lib/admin-fetch", async () => {
  const { ApiError } = await import("@/lib/api-client");
  return { adminFetch: mocks.adminFetch, adminJson: mocks.adminJson, AdminApiError: ApiError };
});
vi.mock("@/lib/api", () => ({ apiUrl: (p: string) => `/api${p}` }));
// #441: lowering stock first reads the order hold queue; here no order holds anything.
vi.mock("@/lib/supabase/client", () => {
  const empty = Promise.resolve({ data: [], error: null });
  const builder = { select: () => builder, eq: () => empty, in: () => empty };
  return { createClient: () => ({ from: () => builder }) };
});
vi.mock("@/hooks/use-toast", () => ({ toast: mocks.toast }));
vi.mock("@/lib/i18n/context", () => ({ useI18n: () => ({ t: (k: string) => k, locale: "az" }) }));
vi.mock("wouter", () => ({
  Link: ({ children, href }: { children: React.ReactNode; href: string }) => React.createElement("a", { href }, children),
}));

import { ApiError } from "@/lib/api-client";
import { scanBarcode } from "@/lib/barcode-scan";
import { StockCell } from "@/components/admin/StockCell";
import { ReceiptScannerBar } from "@/components/admin/ReceiptScannerBar";
import { BarcodeVariantPicker } from "@/components/admin/BarcodeVariantPicker";
import { ACTION_LABEL_KEYS, ENTITY_LABEL_KEYS, getAuditEntityHref } from "@/components/admin/audit-action-labels";
import { InventoryTable } from "@/pages/admin/inventory/InventoryTable";
import { formatAzn as formatMoney } from "@/lib/format-money";
import type { InventoryProduct } from "@/pages/admin/inventory/types";

const h = React.createElement;
const ITEM = {
  variant_id: "v-1", product_id: "p-1", sku: "GG-1", title: "Maket", image: null, options: [], price: 68,
  on_hand: 72, available: 72, reserved_quantity: 0, pack_quantity: 1, reservations: [],
};
const lookup = (items: unknown[]) => ({ matched_by: "search", items });

beforeEach(() => vi.resetAllMocks());
afterEach(() => cleanup());

describe("inventory list total", () => {
  it("adds up the row values, not base price x quantity, for a product with variants", () => {
    const box: InventoryProduct = {
      id: "p-1", title: "Box", sku: "BOX-001", brand: null, image: null, price: 60, stock: 125, on_hand: 125,
      reserved_quantity: 0, available_quantity: 125, deficit_quantity: 0, variant_count: 2, retailValue: 10525,
    } as unknown as InventoryProduct;
    const { container } = render(h(InventoryTable, {
      loading: false, seesValue: true, canSetStock: true, canOpenProduct: true, filter: "all", search: "", categoryFilter: null, urlPage: 1, sortKey: null,
      sortDir: "asc", onSort: vi.fn(), sortedProducts: [box], deadInfoMap: new Map(), totalDeadCapital: null,
      isOutOfStockProduct: () => false, isLowStockProduct: () => false, setProducts: vi.fn(),
    }));
    expect(container.querySelector("tfoot")!.textContent).toContain(formatMoney(10525));
  });
});

describe("finding an item by name or SKU", () => {
  it("falls back to the name search when no barcode fits, and marks what it found", async () => {
    mocks.adminJson.mockRejectedValueOnce(new ApiError("Barcode not found", 404)).mockResolvedValueOnce(lookup([ITEM]));
    const found = await scanBarcode("maket");
    expect(mocks.adminJson).toHaveBeenLastCalledWith("/api/admin/counter/lookup", { method: "POST", body: '{"q":"maket"}' });
    expect(found).toMatchObject([{ byName: true, variant: { id: "v-1", sku: "GG-1" }, product: { title: "Maket" } }]);
  });

  it("does not hide a server failure behind the name search", async () => {
    mocks.adminJson.mockRejectedValueOnce(new ApiError("boom", 500));
    await expect(scanBarcode("maket")).rejects.toThrow("boom");
    expect(mocks.adminJson).toHaveBeenCalledTimes(1);
  });

  it("asks before adding a receipt line for a single name match", async () => {
    mocks.adminJson.mockResolvedValueOnce(lookup([ITEM]));
    const onAddLine = vi.fn().mockResolvedValue({});
    render(h(ReceiptScannerBar, { seesCost: true, canLookup: true, nextSortOrder: 1, onAddLine, onRefresh: async () => {}, onPendingChange: vi.fn() }));
    const input = screen.getByPlaceholderText("Admin.Receipts.scanBarcode");
    fireEvent.change(input, { target: { value: "maket" } });
    fireEvent.submit(input.closest("form")!);
    const pick = await screen.findByRole("option");
    expect(onAddLine).not.toHaveBeenCalled();
    fireEvent.click(pick);
    await waitFor(() => expect(onAddLine).toHaveBeenCalledWith("v-1", 1, undefined, 1, expect.any(String)));
    await waitFor(() => expect(screen.queryByText("Admin.Receipts.adding")).toBeNull());
  });

  it("keeps the system quantity out of the picker while counting", async () => {
    mocks.adminJson.mockRejectedValueOnce(new ApiError("Barcode not found", 404)).mockResolvedValueOnce(lookup([ITEM]));
    const matches = await scanBarcode("maket");
    render(h(BarcodeVariantPicker, { barcode: "maket", matches, onSelect: vi.fn(), hideStock: true }));
    expect(screen.queryByText(/skuStock/)).toBeNull();
    expect(screen.getByText("Admin.Stocktakes.skuLabel")).toBeTruthy();
  });
});

describe("quick stock edit", () => {
  const open = () => {
    render(h(StockCell, { productId: "p-1", initialStock: 73, variantCount: 1, onSaved: vi.fn() }));
    fireEvent.click(screen.getByRole("button", { name: "73" }));
  };

  it.each(["72.5", "-5"])("explains that %s is not accepted and sends nothing", (value) => {
    open();
    fireEvent.change(screen.getByRole("spinbutton"), { target: { value } });
    fireEvent.click(screen.getByTitle("Admin.StockCell.saveTitle"));
    expect(screen.getByRole("alert").textContent).toContain("Admin.StockCell.invalidNumber");
    expect(mocks.adminFetch).not.toHaveBeenCalled();
  });

  it("confirms a saved change", async () => {
    mocks.adminFetch.mockResolvedValueOnce(new Response(JSON.stringify({ stock: 70 }), { status: 200 }));
    open();
    fireEvent.change(screen.getByRole("spinbutton"), { target: { value: "70" } });
    fireEvent.click(screen.getByTitle("Admin.StockCell.saveTitle"));
    await waitFor(() => expect(mocks.toast).toHaveBeenCalledWith({ title: "Admin.StockCell.saved" }));
  });
});

describe("audit labels", () => {
  it("an old bundle's record keeps its name but links nowhere: its page is gone (#341)", () => {
    expect(getAuditEntityHref("bundle", "b-1")).toBeNull();
    expect(ENTITY_LABEL_KEYS.bundle).toBe("Admin.Audit.entities.bundle");
  });

  it("names every action and object the shop admin API writes", () => {
    const routes = join(__dirname, "../../../api-server/src/routes");
    const files = [routes, join(routes, "admin")].flatMap((dir) =>
      readdirSync(dir).filter((f) => f.endsWith(".ts")).map((f) => readFileSync(join(dir, f), "utf8")));
    const found = (re: RegExp) => [...new Set(files.flatMap((s) => [...s.matchAll(re)].map((m) => m[1])))];
    const actions = found(/\baction: "([a-z_]+)"/g);
    expect(actions.length).toBeGreaterThan(50);
    // Built from a variable in the route, so the pattern above cannot see them.
    const indirect = [
      "approve_customer_return", "reject_customer_return", "create_delivery_method", "update_delivery_method",
      "bank_transfer_in", "bank_transfer_out", "cash_top_up", "cash_owner_take_out", "cash_deposit_refund",
      "counter_debt_repayment", "counter_debt_write_off", "plan_assembly_batch", "confirm_assembly",
      "damage_assembly_part", "cancel_assembly_batch", "close_assembly_batch", "break_gift_boxes",
      "receive_courier_units", "mark_courier_units_not_returned", "waive_courier_owed",
    ];
    expect([...actions, ...indirect].filter((a) => !ACTION_LABEL_KEYS[a])).toEqual([]);
    expect(found(/\bentityType: "([a-z_]+)"/g).filter((e) => !ENTITY_LABEL_KEYS[e])).toEqual([]);
  });
});
