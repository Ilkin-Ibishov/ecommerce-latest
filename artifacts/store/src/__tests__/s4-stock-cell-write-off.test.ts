// @vitest-environment jsdom
// S4 (rules §3, AC 21) and #321: the product list's quick stock edit offers the six write-off reasons (no theft),
// sends the chosen one, and tells the owner to enter the cost on the product page when units in are refused (ST060).
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import React from "react";
import { render, fireEvent, waitFor, screen, cleanup } from "@testing-library/react";
import { StockCell } from "@/components/admin/StockCell";
import { checkQuickStock } from "@/components/admin/stock-cell-checks";
import { jsonResponse as json } from "@/__tests__/helpers/http";

const mocks = vi.hoisted(() => ({ adminFetch: vi.fn() }));
vi.mock("@/lib/admin-fetch", () => ({ adminFetch: mocks.adminFetch }));
vi.mock("@/lib/api", () => ({ apiUrl: (p: string) => `/api${p}` }));
vi.mock("@/lib/i18n/context");
vi.mock("wouter");
// #441: lowering stock first reads the order hold queue; here no order holds anything.
vi.mock("@/lib/supabase/client", () => {
  const empty = Promise.resolve({ data: [], error: null });
  const builder = { select: () => builder, eq: () => empty, in: () => empty };
  return { createClient: () => ({ from: () => builder }) };
});

function openEditor(initialStock = 7) {
  const onSaved = vi.fn();
  render(React.createElement(StockCell, { productId: "p-1", initialStock, variantCount: 1, onSaved }));
  fireEvent.click(screen.getByRole("button", { name: String(initialStock) }));
  return onSaved;
}

beforeEach(() => vi.clearAllMocks());
afterEach(() => cleanup());

describe("S4 StockCell write-off reasons", () => {
  it("offers exactly the six reasons, and no theft", () => {
    openEditor();
    fireEvent.change(screen.getAllByRole("combobox")[0], { target: { value: "damage_write_off" } });
    const select = screen.getByLabelText("Admin.WriteOffReasons.label") as HTMLSelectElement;
    const codes = Array.from(select.options).map((o) => o.value).filter(Boolean);
    expect(codes).toEqual(["damaged", "lost", "expired", "sample_gift", "personal_use", "decor"]);
    expect(codes.some((c) => /theft|stolen/i.test(c))).toBe(false);
  });

  it("asks for a reason first, then sends the write-off with it", async () => {
    mocks.adminFetch.mockResolvedValueOnce(json({ success: true, stock: 5 }));
    const onSaved = openEditor();
    fireEvent.change(screen.getByRole("spinbutton"), { target: { value: "5" } });
    fireEvent.change(screen.getAllByRole("combobox")[0], { target: { value: "damage_write_off" } });
    fireEvent.click(screen.getByTitle("Admin.StockCell.saveTitle"));
    expect(screen.getByRole("alert").textContent).toContain("Admin.WriteOffReasons.required");
    expect(mocks.adminFetch).not.toHaveBeenCalled();

    fireEvent.change(screen.getByLabelText("Admin.WriteOffReasons.label"), { target: { value: "expired" } });
    fireEvent.click(screen.getByTitle("Admin.StockCell.saveTitle"));
    await waitFor(() => expect(onSaved).toHaveBeenCalledWith("p-1", 5));
    expect(JSON.parse(mocks.adminFetch.mock.calls[0][1].body)).toEqual({ stock: 5, reason: "damage_write_off", write_off_reason: "expired" });
  });

  it("points to the product page when units in are refused for no cost (ST060)", async () => {
    mocks.adminFetch.mockResolvedValueOnce(json({ error: "cost_required", code: "ST060", items: [{ variant_id: "v-1", sku: null, title: null }] }, 400));
    openEditor();
    fireEvent.change(screen.getByRole("spinbutton"), { target: { value: "12" } });
    fireEvent.click(screen.getByTitle("Admin.StockCell.saveTitle"));
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain("Admin.StockCost.requiredOne");
    expect(screen.getByRole("link", { name: "Admin.StockCost.openProduct" }).getAttribute("href")).toBe("/admin/products/p-1/edit");
  });
});

describe("checkQuickStock", () => {
  const base = { initialStock: 7, reason: "manual_adjustment", writeOffReason: "" };
  it("refuses a non-whole or negative number and skips an unchanged one", () => {
    expect(checkQuickStock({ ...base, value: "2.5" })).toEqual({ kind: "error", messageKey: "Admin.StockCell.invalidNumber" });
    expect(checkQuickStock({ ...base, value: "-1" })).toEqual({ kind: "error", messageKey: "Admin.StockCell.invalidNumber" });
    expect(checkQuickStock({ ...base, value: "7" })).toEqual({ kind: "unchanged" });
  });
  it("needs a write-off to lower stock", () => {
    expect(checkQuickStock({ ...base, reason: "damage_write_off", writeOffReason: "lost", value: "9" }))
      .toEqual({ kind: "error", messageKey: "Admin.WriteOffReasons.mustLower" });
    expect(checkQuickStock({ ...base, value: "9" })).toEqual({ kind: "send", body: { stock: 9, reason: "manual_adjustment" } });
  });
});
