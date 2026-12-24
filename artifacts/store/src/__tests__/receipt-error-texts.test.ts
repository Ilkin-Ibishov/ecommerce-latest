// @vitest-environment jsdom
// What a person reads when a goods receipt request fails, and the date a new receipt starts with.
import { describe, it, expect, vi, afterEach } from "vitest";
import React from "react";
import { render, screen, fireEvent, cleanup } from "@testing-library/react";

const adminJson = vi.hoisted(() => vi.fn());
vi.mock("@/lib/i18n/context");
vi.mock("@/lib/admin-fetch", async () => {
  const { ApiError } = await import("@/lib/api-client");
  return { adminJson, AdminApiError: ApiError };
});
vi.mock("@/lib/hooks/useAdminRole", async () => {
  const { adminRoleFor } = await import("./helpers/admin-role");
  return { useAdminRole: () => adminRoleFor("admin") };
});

import { ApiError } from "@/lib/api-client";
import { receiptErrorKey } from "@/lib/receipt-error";
import { NewReceiptModal } from "@/components/admin/NewReceiptModal";
import az from "@/lib/i18n/messages/az";
import en from "@/lib/i18n/messages/en";
import ru from "@/lib/i18n/messages/ru";

afterEach(() => {
  vi.useRealTimers();
  cleanup();
  adminJson.mockReset();
});

describe("receiptErrorKey", () => {
  it.each([
    ["missing_cost", 400, "ST005", "costMissingToPost"],
    ["empty_lines", 400, "ST004", "noLinesToPost"],
    ["invalid_status", 409, "ST003", "notDraft"],
    ["invalid_status", 409, "ST006", "notPosted"],
    ["insufficient_stock", 409, "ST008", "reverseShort"],
    ["receipt_goods_moved_out", 409, "ST063", "reverseGoodsMovedOut"],
    ["Only draft receipts can be modified", 400, undefined, "notDraft"],
    ["Draft receipt not found", 404, undefined, "notDraft"],
    ["Goods receipt not found", 404, undefined, "notFound"],
    ["Request failed (500)", 500, undefined, "actionFailed"],
  ])("%s (%i) has its own words in every language", (message, status, code, key) => {
    expect(receiptErrorKey(new ApiError(message, status, { code }))).toBe(`Admin.Receipts.${key}`);
    for (const dictionary of [az, en, ru]) {
      const texts = (dictionary as unknown as { Admin: { Receipts: Record<string, string> } }).Admin.Receipts;
      expect(texts[key]).toMatch(/\S \S/);
    }
  });

  it("a refused permission says so; anything else falls back to the text of its place", () => {
    expect(receiptErrorKey(new ApiError("forbidden", 403))).toBe("Admin.Counter.notAllowed");
    expect(receiptErrorKey(new TypeError("Failed to fetch"), "Admin.Receipts.loadFailed")).toBe("Admin.Receipts.loadFailed");
    expect(receiptErrorKey(undefined)).toBe("Admin.Receipts.actionFailed");
  });
});

describe("the new receipt form", () => {
  const show = () => render(React.createElement(NewReceiptModal, { open: true, seesCost: true, onClose: vi.fn(), onCreated: vi.fn() }));

  it("starts with the date in Baku, also after midnight there, when UTC still has the day before", async () => {
    vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-23T21:30:00Z") }); // 01:30 on the 24th in Baku
    adminJson.mockResolvedValue([]);
    show();
    expect(document.querySelector<HTMLInputElement>('input[type="date"]')!.value).toBe("2026-12-24");
    await vi.waitFor(() => expect(adminJson).toHaveBeenCalled());
  });

  it("says in the store's language that the suppliers failed", async () => {
    adminJson.mockRejectedValueOnce(new Error("Request failed (500)"));
    show();
    expect(await screen.findByText("Admin.Receipts.suppliersFailed")).toBeTruthy();
  });

  it("says in the store's language that the receipt failed", async () => {
    adminJson.mockResolvedValueOnce([{ id: "s-1", name: "Aroma", is_active: true }]);
    show();
    await screen.findByText("Aroma");
    adminJson.mockRejectedValueOnce(new Error("Request failed (500)"));
    fireEvent.submit(document.querySelector("form")!);
    expect(await screen.findByText("Admin.Receipts.createFailed")).toBeTruthy();
  });
});
