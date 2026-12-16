// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import React from "react";
import { render, fireEvent, screen, cleanup } from "@testing-library/react";

vi.mock("@/lib/i18n/context", () => ({ useI18n: () => ({ t: (k: string) => k, locale: "en" }) }));

import { CounterCheckoutPanel } from "@/components/admin/counter/CounterCheckoutPanel";
import { PaymentConfirmationModal } from "@/components/admin/counter/PaymentConfirmationModal";
import type { TillPayment } from "@/components/admin/counter/useTillPayment";

afterEach(cleanup);

const mockTill = (allowZeroPriceSale: boolean): TillPayment => ({
  choice: "cash",
  setChoice: () => {},
  split: {},
  setSplit: () => {},
  customer: null,
  setCustomer: () => {},
  cardToCardLabel: "",
  allowZeroPriceSale,
  legs: [{ method: "cash", amount: 0 }],
  problem: null,
  debtAmount: 0,
  needsCustomer: false,
  reset: () => {},
});

describe("counter zero-price sale guard UI", () => {
  it("blocks Complete for sellers on 0-price lines even when setting is enabled", () => {
    render(React.createElement(CounterCheckoutPanel, {
      priced: { bundle_discount: 0, total_amount: 10 },
      isOwner: false,
      discount: "",
      onDiscountChange: () => {},
      till: mockTill(true),
      tenderedAmount: "10",
      onTenderedAmountChange: () => {},
      hasValidCashTender: true,
      changeAmount: 0,
      pending: false,
      outcome: null,
      hasLines: true,
      hasZeroLine: true,
      onCompleteClick: () => {},
      onViewReceipt: () => {},
      onWithdraw: () => {},
    }));
    expect((screen.getByText("Admin.Counter.complete") as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByText("Admin.Counter.zeroSaleSellerBlocked")).toBeTruthy();
  });

  it("blocks owner when setting is disabled and unlocks when enabled", () => {
    const props = {
      priced: { bundle_discount: 0, total_amount: 0 },
      isOwner: true,
      discount: "",
      onDiscountChange: () => {},
      tenderedAmount: "",
      onTenderedAmountChange: () => {},
      hasValidCashTender: true,
      changeAmount: 0,
      pending: false,
      outcome: null,
      hasLines: true,
      hasZeroLine: true,
      onCompleteClick: () => {},
      onViewReceipt: () => {},
      onWithdraw: () => {},
    };
    const { rerender } = render(React.createElement(CounterCheckoutPanel, { ...props, till: mockTill(false) }));
    expect((screen.getByText("Admin.Counter.complete") as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByText("Admin.Counter.zeroSaleDisabledHint")).toBeTruthy();

    rerender(React.createElement(CounterCheckoutPanel, { ...props, till: mockTill(true) }));
    expect((screen.getByText("Admin.Counter.complete") as HTMLButtonElement).disabled).toBe(false);
    expect(screen.getByText("Admin.Counter.zeroSaleOwnerWarning")).toBeTruthy();
  });

  it("validates mandatory owner reason on confirm without disabling confirm button", () => {
    const onConfirm = vi.fn();
    function Harness() {
      const [reason, setReason] = React.useState("");
      return React.createElement(PaymentConfirmationModal, {
        open: true,
        onClose: () => {},
        onConfirm,
        totalAmount: 0,
        till: mockTill(true),
        tenderedAmount: "",
        onTenderedAmountChange: () => {},
        pending: false,
        requiresReason: true,
        reason,
        onReasonChange: setReason,
      });
    }
    render(React.createElement(Harness));
    const confirmBtn = screen.getByText("Admin.Counter.confirmAndComplete") as HTMLButtonElement;
    expect(confirmBtn.disabled).toBe(false);

    fireEvent.click(confirmBtn);
    expect(onConfirm).not.toHaveBeenCalled();
    const textarea = screen.getByLabelText(/Admin\.Counter\.zeroSaleReasonLabel/) as HTMLTextAreaElement;
    expect(textarea.getAttribute("aria-invalid")).toBe("true");
    expect(document.activeElement).toBe(textarea);
    expect(screen.getByText("Admin.Counter.zeroSaleNoteRequired")).toBeTruthy();

    fireEvent.change(textarea, { target: { value: "VIP gift" } });
    expect(textarea.getAttribute("aria-invalid")).toBeNull();
    fireEvent.click(confirmBtn);
    expect(onConfirm).toHaveBeenCalledTimes(1);
  });
});
