// @vitest-environment jsdom
// S3 rules §3 (Cin7 rule): a cancel refused because goods went out tells the owner to correct the cost instead.
import { describe, it, expect, vi } from "vitest";
import type React from "react";
import { renderHook, act } from "@testing-library/react";

vi.mock("@/lib/i18n/context", () => ({ useI18n: () => ({ t: (k: string) => k, locale: "en" }) }));
vi.mock("wouter", () => ({ useLocation: () => ["/", vi.fn()] }));
const adminJson = vi.fn();
vi.mock("@/lib/admin-fetch", async () => {
  const actual = await vi.importActual<typeof import("@/lib/admin-fetch")>("@/lib/admin-fetch");
  return { ...actual, adminJson: (...args: unknown[]) => adminJson(...args) };
});

import { AdminApiError } from "@/lib/admin-fetch";
import { useReceiptActions } from "@/pages/admin/receipt-detail/useReceiptActions";

function setup() {
  return renderHook(() => useReceiptActions({
    receiptId: "r1", receipt: null, lines: [], fetchReceipt: vi.fn(async () => undefined),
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

  it("keeps the server's text for other errors", async () => {
    adminJson.mockRejectedValueOnce(new AdminApiError("insufficient_stock", 409, { code: "ST008" }));
    const { result } = setup();
    act(() => result.current.setReverseReason("wrong price"));
    await act(async () => { await result.current.submitReverse({ preventDefault() {} } as React.FormEvent); });
    expect(result.current.reverseError).toBe("insufficient_stock");
  });
});
