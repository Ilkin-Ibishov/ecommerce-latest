// @vitest-environment jsdom
// S6 at the till (spec AC 1-6, 12): the five payment choices, a split that does not add up holds Complete,
// a debt asks who owes it, and a sale held for the owner offers Withdraw.
import { describe, it, expect, vi, afterEach } from "vitest";
import React from "react";
import { render, fireEvent, screen, cleanup, act } from "@testing-library/react";
import { renderHook } from "@testing-library/react";

vi.mock("@/lib/i18n/context");
vi.mock("@/lib/admin-fetch", async () => {
  const actual = await vi.importActual<typeof import("@/lib/admin-fetch")>("@/lib/admin-fetch");
  return { ...actual, adminFetch: vi.fn(async () => new Response(JSON.stringify({ items: [] }), { status: 200 })) };
});

import { CounterCheckoutPanel } from "@/components/admin/counter/CounterCheckoutPanel";
import { useTillPayment, type TillPayment } from "@/components/admin/counter/useTillPayment";
import type { Outcome } from "@/components/admin/counter/types";

afterEach(cleanup);

const panel = (till: TillPayment, outcome: Outcome | null = null, onWithdraw = () => {}) =>
  React.createElement(CounterCheckoutPanel, {
    priced: { bundle_discount: 0, total_amount: 30 }, overridesLimits: false, discount: "", onDiscountChange: () => {}, till,
    tenderedAmount: "", onTenderedAmountChange: () => {}, hasValidCashTender: true, changeAmount: 0, pending: false,
    outcome, hasLines: true, onCompleteClick: () => {}, onViewReceipt: () => {}, onWithdraw,
  });

describe("S6 till panel", () => {
  it("offers cash, card, card to card, debt and split", () => {
    const { result } = renderHook(() => useTillPayment(30));
    render(panel(result.current));
    for (const k of ["paymentCash", "paymentCard", "paymentCardToCard", "paymentDebt", "paymentSplit"]) {
      expect(screen.getByText(`Admin.Counter.${k}`)).toBeTruthy();
    }
  });

  it("holds Complete until a split adds up, and asks for a customer when part is on debt", () => {
    const { result } = renderHook(() => useTillPayment(30));
    act(() => {
      result.current.setChoice("split");
      result.current.setSplit({ cash: "10", card: "5" });
    });
    const { rerender } = render(panel(result.current));
    expect((screen.getByText("Admin.Counter.complete") as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByText("Admin.Counter.splitSum")).toBeTruthy();
    act(() => result.current.setSplit({ cash: "10", debt: "20" }));
    rerender(panel(result.current));
    expect(screen.getByText("Admin.Counter.debtCustomerTitle")).toBeTruthy();
    expect((screen.getByText("Admin.Counter.complete") as HTMLButtonElement).disabled).toBe(true);
  });

  it("lets the seller withdraw a sale held for approval", () => {
    const { result } = renderHook(() => useTillPayment(30));
    const onWithdraw = vi.fn();
    render(panel(result.current, { kind: "needs_owner", text: "held", saleId: "s1", withdrawable: true }, onWithdraw));
    expect(screen.queryByText("Admin.Counter.viewReceipt")).toBeNull(); // #821: a held sale has no receipt yet
    fireEvent.click(screen.getByText("Admin.Counter.withdrawSale"));
    expect(onWithdraw).toHaveBeenCalledWith("s1");
  });

  it("#821: brings the warning of a held sale into view, not the line of a completed one", () => {
    const { result } = renderHook(() => useTillPayment(30));
    const scroll = vi.fn();
    Element.prototype.scrollIntoView = scroll;
    const { rerender } = render(panel(result.current, { kind: "posted", text: "done", saleId: "s1" }));
    expect(screen.getByText("Admin.Counter.viewReceipt")).toBeTruthy();
    expect(scroll).not.toHaveBeenCalled();
    rerender(panel(result.current, { kind: "needs_owner", text: "held", saleId: "s2" }));
    expect(scroll).toHaveBeenCalledTimes(1);
    expect(scroll.mock.contexts[0]).toBe(screen.getByRole("status"));
  });
});
