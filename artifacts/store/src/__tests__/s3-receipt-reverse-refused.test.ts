// @vitest-environment jsdom
// S3 rules §3 (Cin7 rule): a cancel refused because goods went out tells the owner to correct the cost instead.
import { describe, it, expect, vi } from "vitest";
import type React from "react";
import { renderHook, act } from "@testing-library/react";

vi.mock("@/lib/i18n/context");
vi.mock("wouter");
const adminJson = vi.fn();
vi.mock("@/lib/admin-fetch", async () => {
  const actual = await vi.importActual<typeof import("@/lib/admin-fetch")>("@/lib/admin-fetch");
  return { ...actual, adminJson: (...args: unknown[]) => adminJson(...args) };
});

import { AdminApiError } from "@/lib/admin-fetch";
import { receiptErrorText } from "@/lib/receipt-error";
import { useReceiptActions } from "@/pages/admin/receipt-detail/useReceiptActions";
import az from "@/lib/i18n/messages/az";
import en from "@/lib/i18n/messages/en";
import ru from "@/lib/i18n/messages/ru";

function setup() {
  return renderHook(() => useReceiptActions({
    receiptId: "r1", receipt: null, lines: [], seesCost: true, fetchReceipt: vi.fn(async () => undefined),
    actionLoading: false, setActionLoading: vi.fn(), setErrorMsg: vi.fn(), confirm: vi.fn(async () => true),
  }));
}

describe("S3 receipt cancel refused after goods went out", () => {
  it("shows the cost-correction message for ST063", async () => {
    adminJson.mockRejectedValueOnce(new AdminApiError("receipt_goods_moved_out", 409, { code: "ST063" }));
    const { result } = setup();
    act(() => result.current.setReverseReason("wrong price"));
    await act(async () => { await result.current.submitReverse({ preventDefault() {} } as React.FormEvent); });
    expect(result.current.reverseError).toBe("Admin.Receipts.reverseGoodsMovedOut");
  });

  it("goods held for an order have their own words, never the server's code", async () => {
    adminJson.mockRejectedValueOnce(new AdminApiError("insufficient_stock", 409, { code: "ST008" }));
    const { result } = setup();
    act(() => result.current.setReverseReason("wrong price"));
    await act(async () => { await result.current.submitReverse({ preventDefault() {} } as React.FormEvent); });
    expect(result.current.reverseError).toBe("Admin.Receipts.reverseShort");
  });

  it("lists short item names when ST008 includes items (§3) and has az/en/ru translations", async () => {
    adminJson.mockRejectedValueOnce(new AdminApiError("insufficient_stock", 409, {
      code: "ST008",
      body: {
        error: "insufficient_stock",
        code: "ST008",
        items: [{ variant_id: "v1", title: "Fincan · Qırmızı (CUP-1)", needed: 5, available: 2 }],
      },
    }));
    const { result } = setup();
    act(() => result.current.setReverseReason("wrong price"));
    await act(async () => { await result.current.submitReverse({ preventDefault() {} } as React.FormEvent); });
    expect(result.current.reverseError).toBe("Admin.Receipts.reverseShort Admin.Receipts.reverseShortLine.");

    const formatted = receiptErrorText(
      (k) => (k === "Admin.Receipts.reverseShort" ? "Cannot reverse." : "{title}: needs {needed}, {available} free"),
      new AdminApiError("insufficient_stock", 409, {
        code: "ST008",
        body: { items: [{ title: "Fincan", needed: 5, available: 2 }] },
      }),
    );
    expect(formatted).toBe("Cannot reverse. Fincan: needs 5, 2 free.");

    for (const dict of [az, en, ru]) {
      const receipts = (dict as unknown as { Admin: { Receipts: Record<string, string> } }).Admin.Receipts;
      expect(receipts.reverseShortLine).toContain("{title}");
      expect(receipts.reverseShortLine).toContain("{needed}");
      expect(receipts.reverseShortLine).toContain("{available}");
    }
  });
});
