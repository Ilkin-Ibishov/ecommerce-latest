// @vitest-environment jsdom
// Fast entry on a goods receipt: satio/receipt-fast-entry technical document §9. "AC n" is its acceptance criterion.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import React from "react";
import { render, screen, fireEvent, waitFor, cleanup, within } from "@testing-library/react";
import type { Permission } from "@workspace/common";
import { CANDLE, CODES, TOWER, receiptApi } from "./helpers/receipt-api";

const mocks = vi.hoisted(() => ({ adminJson: vi.fn(), permissions: null as readonly string[] | null }));
vi.mock("@/lib/admin-fetch", async () => {
  const { ApiError } = await import("@/lib/api-client");
  return { adminJson: mocks.adminJson, AdminApiError: ApiError };
});
vi.mock("@/lib/api", () => ({ apiUrl: (p: string) => `/api${p}` }));
vi.mock("@/lib/i18n/context", () => {
  const TEXTS: Record<string, string> = {
    "Admin.Receipts.barcodeNotFound": "notfound:{code}", "Admin.Receipts.lineNotAdded": "failed:{name}",
    "Admin.Receipts.needsChoice": "choose:{code}", "Admin.Receipts.salePrice": "sale {price}",
  };
  return { useI18n: () => ({ t: (k: string) => TEXTS[k] ?? k, locale: "az" }) };
});
vi.mock("@/lib/hooks/useAdminRole", async () => {
  const { adminRoleFor } = await import("./helpers/admin-role");
  return { useAdminRole: () => (mocks.permissions ? adminRoleFor("staff", { permissions: mocks.permissions as readonly Permission[] }) : adminRoleFor("admin")) };
});
vi.mock("wouter", () => ({
  Link: ({ children, href }: { children: React.ReactNode; href: string }) => React.createElement("a", { href }, children),
  useLocation: () => ["/admin/receipts/r-1", vi.fn()],
  useRoute: () => [true, { id: "r-1" }],
}));

import ReceiptDetailPage from "@/pages/admin/ReceiptDetailPage";

let api = receiptApi();
const box = () => screen.getByRole<HTMLInputElement>("combobox", { name: "Admin.Receipts.scanBarcode" });
const quantity = () => screen.getByTitle<HTMLInputElement>("Admin.Receipts.quantity");
const cost = () => screen.getByPlaceholderText<HTMLInputElement>("Admin.Receipts.unitCost");
const post = () => screen.getByRole<HTMLButtonElement>("button", { name: "Admin.Receipts.post" });
const type = (el: HTMLElement, value: string) => fireEvent.change(el, { target: { value } });
const enter = () => fireEvent.submit(box().closest("form")!);
const options = () => screen.findAllByRole("option");
const savedIds = () => api.state.saved.map((l) => l.variant_id);
const open = async () => {
  render(React.createElement(ReceiptDetailPage, {}));
  await screen.findByRole("combobox");
};

beforeEach(() => {
  api = receiptApi();
  mocks.adminJson.mockImplementation(api.adminJson);
  mocks.permissions = null;
});
afterEach(async () => {
  // Lines still on their way would set state after the test environment is gone.
  await waitFor(() => expect(screen.queryByText("Admin.Receipts.adding")).toBeNull());
  cleanup();
});

describe("a whole line and many lines", () => {
  it("AC 6: quantity and cost go with the highlighted match, the fields start again and the box has the focus", async () => {
    await open();
    type(box(), "şam");
    await options();
    cost().focus();
    type(quantity(), "5");
    type(cost(), "15.5");
    expect(screen.getAllByRole("option", { selected: true })).toHaveLength(1);
    enter();
    expect([box().value, quantity().value, cost().value]).toEqual(["", "1", ""]);
    expect(document.activeElement).toBe(box());
    await waitFor(() => expect(api.state.saved).toEqual([{ variant_id: "v-candle", quantity: 5, unit_cost: 15.5, sort_order: 1 }]));
    expect(document.activeElement).toBe(box());
  });

  it("AC 7, 11, 14: scans without a pause are all saved in order, the box never locks, confirming waits", async () => {
    api.state.saved.push({ variant_id: "v-old", quantity: 1, unit_cost: 1, sort_order: 0 }); // written before this change
    await open();
    expect(post().disabled).toBe(false);
    for (const code of [CODES.tower, CODES.candle, CODES.tower]) {
      expect(box().disabled).toBe(false);
      type(box(), code);
      enter();
      expect(box().value).toBe("");
    }
    expect(screen.getByText("Admin.Receipts.adding")).toBeTruthy();
    expect(post().disabled).toBe(true);
    await waitFor(() => expect(screen.queryByText("Admin.Receipts.adding")).toBeNull());
    expect(api.state.saved.map((l) => [l.variant_id, l.sort_order])).toEqual([["v-old", 0], ["v-tower", 1], ["v-candle", 2], ["v-tower", 3]]);
    // One read at the start and one when the queue is empty, not one per line.
    expect(api.state.calls.filter((c) => c === "GET /api/admin/receipts/r-1")).toHaveLength(2);
  });

  it("multiplies by the pack of a scanned box barcode, as before", async () => {
    await open();
    mocks.adminJson.mockImplementation(async (url: string, init?: RequestInit) =>
      url.includes("lookup") ? { matched_by: "barcode", items: [{ ...TOWER, pack_quantity: 12 }] } : api.adminJson(url, init));
    type(box(), CODES.tower);
    type(quantity(), "2");
    enter();
    await waitFor(() => expect(api.state.saved[0]?.quantity).toBe(24));
  });

  // Enter and the button are stopped by the field's own min and step; a click on a match and "Məhsul yarat" are not.
  it.each(["0", "-3", "1.5"])("a click on a match with a quantity of %s is refused, not saved as 1; what was typed stays", async (wrong) => {
    await open();
    type(box(), "şam");
    await options();
    type(quantity(), wrong);
    fireEvent.click(screen.getByRole("option"));
    expect(screen.getByText("Admin.Receipts.qtyPositive")).toBeTruthy();
    expect(document.activeElement).toBe(quantity());
    expect([box().value, quantity().value]).toEqual(["şam", wrong]);
    expect(savedIds()).toEqual([]);
    type(quantity(), "4");
    expect(screen.queryByText("Admin.Receipts.qtyPositive")).toBeNull();
    fireEvent.click(screen.getByRole("option"));
    await waitFor(() => expect(api.state.saved).toEqual([{ variant_id: "v-candle", quantity: 4, sort_order: 1 }]));
  });

  it("an empty quantity is 1, so a scan needs no number", async () => {
    await open();
    type(box(), CODES.tower);
    type(quantity(), "");
    enter();
    await waitFor(() => expect(api.state.saved[0]?.quantity).toBe(1));
  });

  it("AC 8: an unknown code stays on the screen and does not stop the others", async () => {
    await open();
    for (const code of [CODES.tower, CODES.unknown, CODES.candle]) {
      type(box(), code);
      enter();
    }
    const failed = await screen.findByText(`notfound:${CODES.unknown}`);
    await waitFor(() => expect(savedIds()).toEqual(["v-tower", "v-candle"]));
    fireEvent.click(within(failed.closest("li")!).getByRole("button", { name: `Admin.Common.delete ${CODES.unknown}` }));
    expect(screen.queryByText(`notfound:${CODES.unknown}`)).toBeNull();
  });

  it("AC 9: a line that was not saved keeps its numbers, and a retry sends the same", async () => {
    await open();
    api.state.failSave = true;
    type(box(), "şam");
    await options();
    type(quantity(), "5");
    type(cost(), "15.5");
    enter();
    const failed = (await screen.findByText(`failed:${CANDLE.title}`)).closest("li")!;
    expect(failed.textContent).toContain("5");
    expect(failed.textContent).toContain("15.50 AZN");
    api.state.failSave = false;
    fireEvent.click(within(failed).getByRole("button", { name: "Admin.Common.retry" }));
    await waitFor(() => expect(api.state.saved).toEqual([{ variant_id: "v-candle", quantity: 5, unit_cost: 15.5, sort_order: 1 }]));
    expect(screen.queryByText(`failed:${CANDLE.title}`)).toBeNull();
  });

  it("digits that are no barcode but fit a product wait for a choice", async () => {
    await open();
    type(box(), "123456");
    type(quantity(), "3");
    enter();
    const row = (await screen.findByText("choose:123456")).closest("li")!;
    expect(api.state.saved).toEqual([]);
    fireEvent.click(within(row).getByRole("button", { name: "Admin.Common.select" }));
    expect(box().value).toBe("123456");
    await options();
    enter();
    await waitFor(() => expect(api.state.saved).toMatchObject([{ variant_id: "v-tower", quantity: 3 }]));
  });

  it("AC 10: when the read after a line fails, the page stays and offers to read again", async () => {
    await open();
    api.state.failRead = true;
    type(box(), CODES.tower);
    enter();
    const alert = (await screen.findByText("Admin.Receipts.refreshFailed")).closest<HTMLElement>("[role=alert]")!;
    expect(box().disabled).toBe(false);
    expect(post().disabled).toBe(true);
    api.state.failRead = false;
    fireEvent.click(within(alert).getByRole("button", { name: "Admin.Common.retry" }));
    expect(await screen.findByText("Line v-tower")).toBeTruthy();
    expect(screen.queryByText("Admin.Receipts.refreshFailed")).toBeNull();
  });
});

describe("the supplier of a draft", () => {
  const edit = () => {
    fireEvent.click(screen.getByRole("button", { name: "Admin.Common.edit" }));
    return screen.getByLabelText<HTMLSelectElement>("Admin.Receipts.supplier");
  };
  const names = (s: HTMLSelectElement) => [...s.options].map((o) => o.textContent);

  it("AC 15, 16: shows the current one at once, lists the others and saves another", async () => {
    api.state.suppliers = { items: api.state.suppliers, total: 2 };
    await open();
    const select = edit();
    expect(select.selectedOptions[0]!.textContent).toBe("Baku Gift");
    await waitFor(() => expect(names(select)).toEqual(["Admin.Receipts.selectSupplier", "Aroma", "Baku Gift"]));
    expect(select.value).toBe("s-2");
    fireEvent.change(select, { target: { value: "s-1" } });
    fireEvent.submit(select.closest("form")!);
    await waitFor(() => expect(api.state.receipt.supplier_id).toBe("s-1"));
  });

  it("AC 17: keeps an inactive one selected and saves it back", async () => {
    api.state.suppliers = { items: [{ id: "s-1", name: "Aroma", is_active: true }], total: 1 };
    await open();
    const select = edit();
    await waitFor(() => expect(names(select)).toContain("Aroma"));
    expect(select.selectedOptions[0]!.textContent).toBe("Baku Gift");
    fireEvent.submit(select.closest("form")!);
    await waitFor(() => expect(api.state.calls).toContain("PATCH /api/admin/receipts/r-1"));
    expect(api.state.receipt.supplier_id).toBe("s-2");
  });

  it("says so when the list cannot be read, and keeps the current one", async () => {
    api.state.suppliers = new Error("offline");
    await open();
    const select = edit();
    expect(await screen.findByText("Admin.Receipts.suppliersFailed")).toBeTruthy();
    expect(select.value).toBe("s-2");
  });
});
