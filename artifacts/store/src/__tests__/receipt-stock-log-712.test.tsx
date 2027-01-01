// @vitest-environment jsdom
// #712: clicking a search suggestion keeps typed qty/cost; editing qty does not lock cost;
// missing cost with a last purchase clarifies the badge and offers one-click fill;
// stock journal formats English/raw notes and reference IDs.
import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import React from "react";
import { render, fireEvent, screen, cleanup, waitFor } from "@testing-library/react";
import { CANDLE, receiptApi } from "./helpers/receipt-api";

const mocks = vi.hoisted(() => ({ adminJson: vi.fn() }));
vi.mock("@/lib/admin-fetch", async () => {
  const { ApiError } = await import("@/lib/api-client");
  return { adminJson: mocks.adminJson, AdminApiError: ApiError };
});
vi.mock("@/lib/api", () => ({ apiUrl: (p: string) => `/api${p}` }));
vi.mock("@/lib/i18n/context");
vi.mock("@/lib/hooks/useAdminRole", async () => {
  const { adminRoleFor } = await import("./helpers/admin-role");
  return { useAdminRole: () => adminRoleFor("admin") };
});
vi.mock("wouter", () => ({
  Link: ({ children, href }: { children: React.ReactNode; href: string }) => React.createElement("a", { href }, children),
  useLocation: () => ["/admin/receipts/r-1", vi.fn()],
  useRoute: () => [true, { id: "r-1" }],
}));

import ReceiptDetailPage from "@/pages/admin/ReceiptDetailPage";
import { ReceiptLinesTable, type ReceiptLineItem } from "@/components/admin/ReceiptLinesTable";
import { formatMovementNote, formatMovementRef } from "@/components/admin/VariantMovementHistoryModal";

const baseLine = (over: Partial<ReceiptLineItem> = {}): ReceiptLineItem => ({
  id: "l1", variant_id: "v1", sku: "SKU-1", product_title: "Keramika fincan", quantity: 2, ...over,
});

beforeEach(() => {
  vi.clearAllMocks();
});
afterEach(cleanup);

describe("goods receipt and stock journal (#712)", () => {
  it("clicking a lookup suggestion sends the typed quantity and unit cost", async () => {
    const api = receiptApi();
    mocks.adminJson.mockImplementation(api.adminJson);
    render(<ReceiptDetailPage />);
    const box = await screen.findByRole<HTMLInputElement>("combobox", { name: "Admin.Receipts.scanBarcode" });
    fireEvent.change(box, { target: { value: "şam" } });
    const option = await screen.findByRole("option");
    fireEvent.change(screen.getByTitle("Admin.Receipts.quantity"), { target: { value: "5" } });
    fireEvent.change(screen.getByPlaceholderText("Admin.Receipts.unitCost"), { target: { value: "14" } });
    fireEvent.click(option);
    await waitFor(() =>
      expect(api.state.saved).toEqual([{ variant_id: CANDLE.variant_id, quantity: 5, unit_cost: 14, sort_order: 1 }]),
    );
    await waitFor(() => expect(screen.queryByText("Admin.Receipts.adding")).toBeNull());
  });

  it("editing quantity does not disable the cost field while saving", async () => {
    let finishSave!: () => void;
    const onUpdateLine = vi.fn(() => new Promise<void>((r) => { finishSave = r; }));
    render(
      <ReceiptLinesTable
        lines={[baseLine()]}
        isDraft
        seesCost
        onDeleteLine={vi.fn()}
        onUpdateLine={onUpdateLine}
      />,
    );
    const qty = screen.getByLabelText("Admin.Receipts.quantity Keramika fincan") as HTMLInputElement;
    const cost = screen.getByLabelText("Admin.Receipts.unitCost Keramika fincan") as HTMLInputElement;
    fireEvent.change(qty, { target: { value: "5" } });
    fireEvent.blur(qty);
    await waitFor(() => expect(qty.disabled).toBe(true));
    expect(cost.disabled).toBe(false);
    fireEvent.change(cost, { target: { value: "14" } });
    expect(cost.value).toBe("14");
    finishSave();
    await waitFor(() => expect(qty.disabled).toBe(false));
  });

  it("clarifies the missing-cost badge when a last purchase price exists and applies it in one click", async () => {
    const onUpdateLine = vi.fn(async () => undefined);
    render(
      <ReceiptLinesTable
        lines={[baseLine({ unit_cost: null, last_unit_cost: 14, last_cost_at: "2026-12-16T00:00:00Z" })]}
        isDraft
        seesCost
        onDeleteLine={vi.fn()}
        onUpdateLine={onUpdateLine}
      />,
    );
    expect(screen.getByText("Admin.Receipts.missingCostThisReceipt")).toBeTruthy();
    expect(screen.queryByText("Admin.Receipts.missingCost")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Admin.Receipts.useLastPurchase" }));
    await waitFor(() => expect(onUpdateLine).toHaveBeenCalledWith("l1", { unit_cost: 14 }));
  });

  it("formats known movement notes and document references without leaking raw UUIDs", () => {
    const t = (k: string) => k;
    expect(formatMovementNote("Received from courier", t)).toBe("Admin.Variants.noteReceivedFromCourier");
    expect(formatMovementNote("Initial variant opening balance", t)).toBe("Admin.Variants.noteOpeningBalance");
    expect(formatMovementNote("return:1", t)).toBe("Admin.Variants.noteReturnNumber");
    expect(formatMovementNote("Custom note", t)).toBe("Custom note");

    const uuid = "11111111-2222-3333-4444-555555555555";
    expect(formatMovementRef({ reference_type: "goods_receipt_line", reference_id: uuid, reference_label: "GR-2026-0007" }, t))
      .toBe("Admin.Variants.refReceipt");
    expect(formatMovementRef({ reference_type: "order", reference_id: "c65753b7-2222-3333-4444-555555555555", reference_label: null }, t))
      .toBe("Admin.Variants.refOrder");
    expect(formatMovementRef({ reference_type: "goods_receipt_line", reference_id: uuid, reference_label: null }, t))
      .toBeNull();
  });
});
