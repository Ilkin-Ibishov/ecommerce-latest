// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import React from "react";
import { render, screen, fireEvent, waitFor, cleanup } from "@testing-library/react";
import ReceiptsPage from "@/pages/admin/ReceiptsPage";
import ReceiptDetailPage from "@/pages/admin/ReceiptDetailPage";
import { NewReceiptModal } from "@/components/admin/NewReceiptModal";

const mocks = vi.hoisted(() => ({
  adminJson: vi.fn(),
  setLocation: vi.fn(),
  isAdmin: true,
}));

vi.mock("@/lib/admin-fetch", () => ({ adminJson: mocks.adminJson }));
vi.mock("@/lib/api", () => ({ apiUrl: (p: string) => `/api${p}` }));
vi.mock("@/lib/i18n/context");
vi.mock("@/lib/hooks/useAdminRole", async () => { const { adminRoleFor } = await import("./helpers/admin-role"); return { useAdminRole: () => adminRoleFor(mocks.isAdmin ? "admin" : "staff") }; });
vi.mock("wouter", () => ({
  Link: ({ children, href }: { children: React.ReactNode; href: string }) =>
    React.createElement("a", { href }, children),
  useLocation: () => ["/admin/receipts", mocks.setLocation],
  useRoute: () => [true, { id: "rcpt-1" }],
  useSearch: () => "",
}));

beforeEach(() => {
  vi.clearAllMocks();
  mocks.isAdmin = true;
});
afterEach(() => cleanup());

describe("STK-001 / STK-002 / STK-006: Receipts UI contracts", () => {
  it("STK-001: ReceiptsPage renders bare array response with supplier_name", async () => {
    mocks.adminJson.mockResolvedValueOnce([
      {
        id: "rcpt-1",
        receipt_number: "GR-1001",
        supplier_id: "sup-1",
        supplier_name: "Baku Wholesale",
        posting_date: "2026-12-01T12:00:00Z",
        reference_note: "INV-55",
        note: "First drop",
        status: "draft",
        transaction_id: null,
        total_quantity: 5,
        created_at: "2026-12-01T12:00:00Z",
      },
    ]);

    render(React.createElement(ReceiptsPage));
    expect(await screen.findByText("GR-1001")).toBeTruthy();
    expect(screen.getByText("Baku Wholesale")).toBeTruthy();
  });

  it("STK-001 & STK-006: ReceiptDetailPage renders bare detail object, flat lines, numeric additional_costs, disables Post on missing cost, and edits line cost inline", async () => {
    const detailPayload = {
      id: "rcpt-1",
      receipt_number: "GR-1001",
      supplier_id: "sup-1",
      supplier_name: "Baku Wholesale",
      posting_date: "2026-12-01T12:00:00Z",
      reference_note: "INV-55",
      note: "Check fragile boxes",
      status: "draft",
      transaction_id: null,
      total_quantity: 4,
      total_cost: 55,
      additional_costs: 15,
      lines: [
        {
          id: "line-1",
          receipt_id: "rcpt-1",
          variant_id: "var-1",
          sku: "SKU-TEA",
          unit_of_measure: "pcs",
          product_title: "Glass Teapot",
          quantity: 2,
          unit_cost: 20,
          total_cost: 40,
        },
        {
          id: "line-2",
          receipt_id: "rcpt-1",
          variant_id: "var-2",
          sku: "SKU-CUP",
          unit_of_measure: "pcs",
          product_title: "Tea Cup",
          quantity: 2,
          unit_cost: null,
          total_cost: null,
        },
      ],
      created_at: "2026-12-01T12:00:00Z",
      updated_at: "2026-12-01T12:00:00Z",
    };

    mocks.adminJson.mockResolvedValue(detailPayload);
    render(React.createElement(ReceiptDetailPage, { id: "rcpt-1" }));

    expect(await screen.findByText("Glass Teapot")).toBeTruthy();
    expect(screen.getByText("SKU-TEA")).toBeTruthy();
    expect(screen.getByText("Baku Wholesale")).toBeTruthy();
    expect(screen.getByText("Check fragile boxes")).toBeTruthy();
    // Grand total = 40.00 items + 15.00 additional_costs = 55.00
    expect(screen.getByText("55.00 AZN")).toBeTruthy();

    // Post button is disabled while line-2 lacks unit_cost
    const postBtn = screen.getByRole("button", { name: /Admin\.Receipts\.post/i }) as HTMLButtonElement;
    expect(postBtn.disabled).toBe(true);

    // Fill inline unit cost for Tea Cup and blur -> calls PATCH /admin/receipts/rcpt-1/lines/line-2
    const cupCostInput = screen.getByLabelText("Admin.Receipts.unitCost Tea Cup") as HTMLInputElement;
    fireEvent.change(cupCostInput, { target: { value: "7.5" } });
    fireEvent.blur(cupCostInput);

    await waitFor(() => {
      expect(mocks.adminJson).toHaveBeenCalledWith("/api/admin/receipts/rcpt-1/lines/line-2", {
        method: "PATCH",
        body: JSON.stringify({ unit_cost: 7.5 }),
      });
    });

    // The refetch after saving must not unmount the page
    expect(cupCostInput.isConnected).toBe(true);

    // Discard draft opens confirm dialog and calls DELETE /admin/receipts/rcpt-1
    const discardBtn = screen.getByRole("button", { name: /^Admin\.Common\.delete$/i });
    fireEvent.click(discardBtn);
    const confirmBtn = await screen.findByRole("button", { name: "Admin.Common.confirm" });
    fireEvent.click(confirmBtn);

    await waitFor(() => {
      expect(mocks.adminJson).toHaveBeenCalledWith("/api/admin/receipts/rcpt-1", { method: "DELETE" });
      expect(mocks.setLocation).toHaveBeenCalledWith("/admin/receipts");
    });
  });

  it("STK-002: NewReceiptModal loads bare suppliers array, submits exact API fields, and reads res.id", async () => {
    const onCreated = vi.fn();
    const onClose = vi.fn();
    mocks.adminJson
      .mockResolvedValueOnce([
        { id: "sup-active", name: "Active Vendor", contact_info: "+994501112233", notes: null, is_active: true },
        { id: "sup-inactive", name: "Old Vendor", contact_info: null, notes: null, is_active: false },
      ])
      .mockResolvedValueOnce({ id: "new-rcpt-99", receipt_number: "GR-NEW" });

    render(
      React.createElement(NewReceiptModal, {
        open: true,
        seesCost: true,
        onClose,
        onCreated,
      }),
    );

    expect(await screen.findByText("Active Vendor")).toBeTruthy();
    expect(screen.queryByText("Old Vendor")).toBeNull();

    const supplierSelect = document.querySelector('select[name="supplier_id"]') as HTMLSelectElement;
    expect(supplierSelect.value).toBe("");
    expect(supplierSelect.required).toBe(false);

    const refInput = document.querySelector('input[name="reference_note"]') as HTMLInputElement;
    const costInput = document.querySelector('input[name="additional_costs"]') as HTMLInputElement;
    const noteInput = document.querySelector('textarea[name="note"]') as HTMLTextAreaElement;

    fireEvent.change(refInput, { target: { value: "INV-2026" } });
    fireEvent.change(costInput, { target: { value: "22.5" } });
    fireEvent.change(noteInput, { target: { value: "Delivered by truck" } });

    const form = refInput.closest("form") as HTMLFormElement;
    fireEvent.submit(form);

    await waitFor(() => {
      expect(onCreated).toHaveBeenCalledWith("new-rcpt-99");
      expect(onClose).toHaveBeenCalled();
    });

    const postCall = mocks.adminJson.mock.calls.find((c) => c[0] === "/api/admin/receipts");
    expect(postCall).toBeTruthy();
    const sentBody = JSON.parse(postCall![1].body as string);
    expect(sentBody).toMatchObject({
      supplier_id: null,
      reference_note: "INV-2026",
      note: "Delivered by truck",
      additional_costs: 22.5,
    });
    expect("receipt_number" in sentBody).toBe(false);
    expect("notes" in sentBody).toBe(false);
  });
});
