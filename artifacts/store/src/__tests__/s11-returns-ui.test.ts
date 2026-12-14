// @vitest-environment jsdom
// S11 returns screens (docs/archive/tasks/s11-returns.md): the source shapes the form works with, the body it sends, the words
// for each refusal, and the form's guards (preview before save, one key per body, owner wait shown).
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import React from "react";
import { render, screen, fireEvent, waitFor, cleanup } from "@testing-library/react";

const mocks = vi.hoisted(() => ({ adminJson: vi.fn(), navigate: vi.fn() }));

vi.mock("@/lib/admin-fetch", async () => {
  const actual = await vi.importActual<typeof import("@/lib/admin-fetch")>("@/lib/admin-fetch");
  return { ...actual, adminJson: mocks.adminJson };
});
vi.mock("@/lib/api", () => ({ apiUrl: (p: string) => `/api${p}` }));
vi.mock("@/lib/i18n/context", () => ({ useI18n: () => ({ t: (k: string) => k, locale: "en" }) }));
vi.mock("wouter", async () => {
  const actual = await vi.importActual<typeof import("wouter")>("wouter");
  return { ...actual, useLocation: () => ["/admin/returns/new", mocks.navigate] };
});

import { ApiError } from "@/lib/api-client";
import { returnBody, returnError, toSource } from "@/lib/returns";
import { ReturnForm } from "@/components/admin/returns/ReturnForm";

const saleRaw = {
  source: "counter_sale", sale_id: "s-1", sale_number: 125, status: "posted", sold_on: "2026-12-14", customer_name: null,
  lines: [
    { line_no: 1, title: "Mug", sku: "M1", quantity: 3, net_line_total: 29, returned: 1, is_box: false },
    { line_no: 2, title: "Gift box", sku: "B1", quantity: 1, net_line_total: 20, returned: 1, is_box: true },
  ],
  returns: [{ id: "r-0", return_number: 1, status: "posted", refund_total: 9.67 }],
};
const orderRaw = {
  source: "order", order_id: "3f2c1a00-0000-4000-8000-000000000001", status: "delivered", paid_by_transfer: 0,
  transfer_refundable: 0, delivered_on: "2026-12-13",
  lines: [{ order_item_id: "oi-1", title: "Lamp", sku: "L1", quantity: 2, delivered: 1, paid_total: 18, returned: 0 }],
  returns: [],
};

beforeEach(() => { mocks.adminJson.mockReset(); mocks.navigate.mockReset(); });
afterEach(cleanup);

describe("return source", () => {
  it("counts what is left on a till line and names the receipt", () => {
    const s = toSource(saleRaw);
    expect(s.label).toBe("#125");
    expect(s.lines.map((l) => [l.key, l.left, l.isBox])).toEqual([["1", 2, false], ["2", 0, true]]);
  });
  it("counts only the units the customer kept on an order", () => {
    const s = toSource(orderRaw);
    expect(s.label).toBe("3F2C1A00");
    expect(s.lines[0]).toMatchObject({ key: "oi-1", left: 1, amount: 18 });
  });
});

describe("return body", () => {
  it("sends only lines with units, by line number for a till sale", () => {
    const body = returnBody(toSource(saleRaw), { "1": { quantity: 2, reason: "faulty" }, "2": { quantity: 0, reason: "change_of_mind" } },
      { method: "cash", transfer: "", note: " " });
    expect(body).toEqual({ source: "counter_sale", sale_id: "s-1", note: null, lines: [{ line_no: 1, quantity: 2, reason: "faulty" }] });
  });
  it("sends the order's way and a transfer rounded to qəpik", () => {
    const body = returnBody(toSource(orderRaw), {}, { method: "card_to_card", transfer: "4.999", note: "late" });
    expect(body).toEqual({
      source: "order", order_id: orderRaw.order_id, method: "card_to_card", note: "late", transfer_amount: 5, lines: [],
    });
  });
});

describe("refusals in words", () => {
  it("names each database code and falls back to the general text", () => {
    expect(returnError(new ApiError("x", 409, { code: "ST165" }), (k) => k)).toBe("Admin.Returns.err_ST165");
    expect(returnError(new ApiError("x", 400), (k) => k)).toBe("Admin.Returns.err_invalid");
    expect(returnError(new Error("x"), (k) => k)).toBe("Admin.Returns.failed");
  });
});

describe("the return form", () => {
  const preview = { refund_total: 19.33, waits_for_owner: true, refunds: [{ method: "cash", amount: 19.33 }] };

  it("shows the money back before saving and says a seller's return waits", async () => {
    mocks.adminJson.mockResolvedValueOnce(preview);
    render(React.createElement(ReturnForm, { source: toSource(saleRaw) }));
    const save = () => screen.getByRole("button", { name: "Admin.Returns.sendForApproval" }) as HTMLButtonElement;
    expect((screen.getByRole("button", { name: "Admin.Returns.preview" }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(screen.getByLabelText("Admin.Returns.quantity"), { target: { value: "2" } });
    fireEvent.click(screen.getByRole("button", { name: "Admin.Returns.preview" }));
    await screen.findByText("Admin.Returns.waitsForOwner");
    expect(mocks.adminJson.mock.calls[0][0]).toBe("/api/admin/returns/preview");
    expect(save().disabled).toBe(false);
  });

  it("keeps one key for a resend of the same return", async () => {
    mocks.adminJson
      .mockResolvedValueOnce({ ...preview, waits_for_owner: false })
      .mockRejectedValueOnce(new Error("network"))
      .mockResolvedValueOnce({ id: "r-9" });
    render(React.createElement(ReturnForm, { source: toSource(saleRaw) }));
    fireEvent.change(screen.getByLabelText("Admin.Returns.quantity"), { target: { value: "5" } });
    fireEvent.click(screen.getByRole("button", { name: "Admin.Returns.preview" }));
    const record = await screen.findByRole("button", { name: "Admin.Returns.record" });
    fireEvent.click(record);
    await screen.findByText("Admin.Returns.failed");
    fireEvent.click(record);
    await waitFor(() => expect(mocks.navigate).toHaveBeenCalledWith("/admin/returns/r-9"));
    const [, first, second] = mocks.adminJson.mock.calls;
    expect(JSON.parse(String(first[1].body)).lines).toEqual([{ line_no: 1, quantity: 2, reason: "change_of_mind" }]);
    expect(first[1].headers["Idempotency-Key"]).toBe(second[1].headers["Idempotency-Key"]);
  });

  it("asks how an order's money goes back", () => {
    render(React.createElement(ReturnForm, { source: toSource(orderRaw) }));
    expect(screen.getByRole("radiogroup", { name: "Admin.Returns.orderMethod" })).toBeTruthy();
  });
});
