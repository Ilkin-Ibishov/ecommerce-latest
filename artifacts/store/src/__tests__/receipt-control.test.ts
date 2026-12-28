// @vitest-environment jsdom
// The list of goods receipts, its names, reversing one and starting again: docs/archive/design-notes/goods-receipt-large-invoices.md.
// "AC n" is an acceptance criterion of the technical document.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import React from "react";
import { render, screen, fireEvent, waitFor, cleanup, within } from "@testing-library/react";
import type { Permission } from "@workspace/common";
import { receiptApi } from "./helpers/receipt-api";

const mocks = vi.hoisted(() => ({
  adminJson: vi.fn(), go: vi.fn(), search: "", permissions: null as readonly string[] | null,
}));
vi.mock("@/lib/admin-fetch", async () => {
  const { ApiError } = await import("@/lib/api-client");
  return { adminJson: mocks.adminJson, AdminApiError: ApiError };
});
vi.mock("@/lib/api", () => ({ apiUrl: (p: string) => `/api${p}` }));
vi.mock("@/hooks/use-toast", () => ({ toast: vi.fn() }));
// The Azerbaijani texts themselves: a placeholder that is not filled shows up as "{…}".
vi.mock("@/lib/i18n/context", async () => {
  const { default: az } = await import("@/lib/i18n/messages/az");
  const t = (key: string) => {
    const text = key.split(".").reduce<unknown>((o, k) => (o as Record<string, unknown> | undefined)?.[k], az);
    return typeof text === "string" ? text : key;
  };
  return { useI18n: () => ({ t, locale: "az" }) };
});
vi.mock("@/lib/hooks/useAdminRole", async () => {
  const { adminRoleFor } = await import("./helpers/admin-role");
  return { useAdminRole: () => (mocks.permissions ? adminRoleFor("staff", { permissions: mocks.permissions as readonly Permission[] }) : adminRoleFor("admin")) };
});
vi.mock("wouter", () => ({
  Link: ({ children, href }: { children: React.ReactNode; href: string }) => React.createElement("a", { href }, children),
  useLocation: () => ["/admin/receipts", mocks.go],
  useSearch: () => mocks.search,
  useRoute: () => [true, { id: "r-1" }],
}));

import ReceiptsPage from "@/pages/admin/ReceiptsPage";
import ReceiptDetailPage from "@/pages/admin/ReceiptDetailPage";

const SELLER = ["stock.view", "stock.manage", "counter.view"];
const REVERSED = {
  status: "reversed", reversal_reason: "Qiymət: səhv yazılıb", reversed_at: "2026-12-22T13:15:00Z", reversed_by_name: "Nigar", copy: null, copied_from: null,
};
let api = receiptApi();
const openReceipt = async (over: Record<string, unknown> = {}) => {
  Object.assign(api.state.receipt, over);
  render(React.createElement(ReceiptDetailPage, {}));
  await screen.findByText("GR-1");
};
const button = (name: string) => screen.queryByRole<HTMLButtonElement>("button", { name });

beforeEach(() => {
  api = receiptApi();
  mocks.adminJson.mockReset().mockImplementation(api.adminJson);
  mocks.go.mockClear();
  mocks.search = "";
  mocks.permissions = null;
});
afterEach(() => cleanup());

describe("the list", () => {
  const row = {
    id: "r-1", receipt_number: "GR-2026-0005", supplier_id: "s-2", supplier_name: "Baku Gift", status: "draft", posting_date: "2026-12-22T00:00:00Z",
    reference_note: "INV-7", note: null, line_count: 2, total_quantity: 3, total_cost: 85.5, additional_costs: 10, created_at: "",
  };
  const list = async (...items: Array<Record<string, unknown>>) => {
    mocks.adminJson.mockImplementation(async (url: string) => (url.includes("/admin/receipts?") ? { items, total: items.length } : api.adminJson(url)));
    render(React.createElement(ReceiptsPage));
    if (items.length > 0) await screen.findByText(String(items[0]!.receipt_number));
  };
  const cell = (label: string) => document.querySelector(`td[data-label="${label}"]`)?.textContent;

  it("AC 10, 12: shows the invoice number, lines and units, and the amount; the search says what it looks in", async () => {
    await list(row);
    expect([cell("Qaimə №"), cell("Mal"), cell("Məbləğ")]).toEqual(["INV-7", "2 sətir, cəmi miqdar 3", "85.50 AZN"]);
    expect(screen.getByRole("searchbox", { name: "Qəbz №, qaimə №, təchizatçı, qeyd" })).toBeTruthy();
  });

  it("a receipt with no lines and no invoice number has dashes", async () => {
    await list({ ...row, reference_note: null, line_count: 0, total_quantity: 0, total_cost: 0 });
    expect([cell("Qaimə №"), cell("Mal")]).toEqual(["—", "—"]);
  });

  it("an older API sends no line count: the units show alone", async () => {
    await list({ ...row, line_count: undefined });
    expect(cell("Mal")).toBe("3");
  });

  it("AC 11: without money.view there is no amount column", async () => {
    mocks.permissions = SELLER;
    await list({ ...row, total_cost: undefined, additional_costs: undefined });
    expect(screen.queryByText("Məbləğ")).toBeNull();
    expect(document.body.textContent).not.toContain("AZN");
  });

  it("AC 22: ?new=1 opens the form and leaves the address, keeping the rest of it", async () => {
    mocks.search = "q=INV&new=1";
    await list(row);
    expect(await screen.findByRole("dialog", { name: "Yeni qəbz" })).toBeTruthy();
    expect(mocks.go).toHaveBeenCalledWith("/admin/receipts?q=INV", { replace: true });
  });

  it("without the parameter, or without stock.manage, the form stays closed", async () => {
    await list(row);
    expect(screen.queryByRole("dialog")).toBeNull();
    cleanup();
    mocks.search = "new=1";
    mocks.permissions = ["stock.view"];
    await list(row);
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(mocks.go).not.toHaveBeenCalled();
  });
});

describe("names", () => {
  it("AC 14: the invoice number is \"Qaimə №\" in the form, in the header editor and on the receipt", async () => {
    mocks.search = "new=1";
    render(React.createElement(ReceiptsPage));
    expect(await screen.findByLabelText("Qaimə №")).toBeTruthy();
    expect(document.body.textContent).not.toMatch(/\(Ref\)|İstinad/);
    cleanup();
    await openReceipt({ reference_note: "INV-7" });
    expect(screen.getByText("Qaimə №").parentElement!.textContent).toContain("INV-7");
    fireEvent.click(button("Redaktə et")!);
    expect((await screen.findByLabelText<HTMLInputElement>("Qaimə №")).value).toBe("INV-7");
    expect(document.body.textContent).not.toMatch(/\(Ref\)|İstinad/);
  });

  it("a line shows its option values under the name, and the SKU under its own heading", async () => {
    api.state.saved.push({ variant_id: "v-1", quantity: 1, sort_order: 1 }, { variant_id: "v-2", quantity: 1, sort_order: 2 });
    api.state.lineFields = { "v-1": { options: ["Qırmızı", "Böyük"] }, "v-2": { options: [] } };
    await openReceipt();
    expect(screen.getByText("Line v-1").closest("td")!.textContent).toContain("Qırmızı · Böyük");
    expect(screen.getByRole("columnheader", { name: "Kod (SKU)" })).toBeTruthy();
  });
});

describe("reversing", () => {
  const ask = async () => {
    await openReceipt({ status: "posted" });
    fireEvent.click(button("Qəbzi ləğv et")!);
    return within(await screen.findByRole("dialog"));
  };

  it("AC 15: the window closes with \"Bağla\" and changes nothing; no button says just \"Ləğv et\"", async () => {
    const dialog = await ask();
    expect(dialog.getByText("GR-1 ləğv edilsin? Malı anbar qalığından çıxılacaq.")).toBeTruthy();
    expect(dialog.queryByRole("button", { name: "Ləğv et" })).toBeNull();
    fireEvent.click(dialog.getAllByRole("button", { name: "Bağla" })[0]!);
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(api.state.calls.filter((c) => c.startsWith("POST"))).toEqual([]);
  });

  it("AC 15, 16: \"Qəbzi ləğv et\" sends the reason, which then stands on the receipt", async () => {
    const dialog = await ask();
    fireEvent.change(dialog.getByLabelText("Ləğv səbəbi"), { target: { value: "Səhv təchizatçı" } });
    fireEvent.click(dialog.getByRole("button", { name: "Qəbzi ləğv et" }));
    expect(await screen.findByText("Səhv təchizatçı")).toBeTruthy();
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("AC 16: a reversed receipt shows why, who and when", async () => {
    await openReceipt(REVERSED);
    expect(screen.getByText("Ləğv səbəbi").parentElement!.textContent).toContain("Qiymət: səhv yazılıb");
    expect(screen.getByText("Ləğv edən").parentElement!.textContent).toMatch(/Nigar.*2026/);
  });

  it("with an older API, or nothing found, there are no empty fields", async () => {
    await openReceipt({ status: "reversed" });
    expect(screen.queryByText("Ləğv səbəbi")).toBeNull();
    expect(screen.queryByText("Ləğv edən")).toBeNull();
    expect(button("Yeni qaralama yarat")).toBeNull();
  });
});

describe("a new draft from a reversed receipt", () => {
  it("AC 17: makes it and opens it, also without money.view", async () => {
    mocks.permissions = SELLER;
    await openReceipt(REVERSED);
    fireEvent.click(button("Yeni qaralama yarat")!);
    await waitFor(() => expect(mocks.go).toHaveBeenCalledWith("/admin/receipts/r-2"));
    expect(api.state.calls.filter((c) => c.startsWith("POST"))).toEqual(["POST /api/admin/receipts/r-1/copy"]);
  });

  it("AC 18: once it exists there is a link to it, not a button; it links back", async () => {
    await openReceipt({ ...REVERSED, copy: { id: "r-2", receipt_number: "GR-2026-0006" } });
    expect(button("Yeni qaralama yarat")).toBeNull();
    expect(screen.getByRole("link", { name: "GR-2026-0006" }).getAttribute("href")).toBe("/admin/receipts/r-2");
    cleanup();
    api = receiptApi();
    mocks.adminJson.mockImplementation(api.adminJson);
    await openReceipt({ copied_from: { id: "r-0", receipt_number: "GR-2026-0004" } });
    expect(screen.getByText("Əvəz etdiyi qəbz").parentElement!.textContent).toContain("GR-2026-0004");
  });

  it("AC 19: a draft, a confirmed receipt and a person without stock.manage have no such button", async () => {
    for (const status of ["draft", "posted"]) {
      await openReceipt({ status, copied_from: null });
      expect(button("Yeni qaralama yarat")).toBeNull();
      cleanup();
    }
    mocks.permissions = ["stock.view"];
    await openReceipt(REVERSED);
    expect(button("Yeni qaralama yarat")).toBeNull();
  });

  it("a refusal stays on the page as an error", async () => {
    await openReceipt(REVERSED);
    mocks.adminJson.mockRejectedValueOnce(new Error("offline"));
    fireEvent.click(button("Yeni qaralama yarat")!);
    expect((await screen.findByRole("alert")).textContent).toContain("Əməliyyat alınmadı. Yenidən cəhd edin.");
    expect(mocks.go).not.toHaveBeenCalled();
  });
});
