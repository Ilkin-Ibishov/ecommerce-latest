// @vitest-environment jsdom
// S4 audit fix at the till (docs/archive/audits/claude-s4-stock-flows-audit-orders-till.md):
// finding 7, a hold pick-up's receipt adds up to the agreed price and shows the deposit and the balance paid.
import { describe, it, expect, afterEach } from "vitest";
import React from "react";
import { render, screen, cleanup } from "@testing-library/react";
import { ReceiptBody, type ReceiptSaleData } from "@/components/admin/counter/ReceiptBody";

afterEach(cleanup);

const labels = {
  defaultTitle: "Receipt", salePrefix: "Sale", voidedSuffix: " (VOID)", cashierLabel: "Cashier:", productFallback: "Item",
  discountLabel: "Discount:", totalLabel: "TOTAL:", paymentMethodLabel: "Pay:", paymentMethods: { cash: "Cash" },
  depositLabel: "Deposit paid:", paidNowLabel: "Paid now:", thankYou: "Thanks", currencyCode: "AZN", showLineCurrency: true,
};
const pickup = (deposit: number): ReceiptSaleData => ({
  sale_number: 9, sold_at: "2026-12-14T10:00:00Z", payment_method: "cash", status: "posted",
  bundle_discount: 0, owner_discount: 0, total_amount: 10, deposit_amount: deposit,
  lines: [{ line_no: 1, quantity: 3, charged_unit_price: 3.33, net_line_total: 10, product_variants: null }],
});

describe("S4 audit finding 7: a hold pick-up receipt", () => {
  it("prints the line at the agreed total, so the lines add up to the total", () => {
    render(React.createElement(ReceiptBody, { id: "r", sale: pickup(4), shop: { name: "Shop", phone: "" }, locale: "en", labels }));
    expect(screen.getByText("3 × 3.33")).toBeTruthy();
    expect(screen.getAllByText("10.00 AZN")).toHaveLength(2);
    expect(screen.queryByText("9.99 AZN")).toBeNull();
  });

  it("shows the deposit paid before and the balance paid at pick-up", () => {
    render(React.createElement(ReceiptBody, { id: "r", sale: pickup(4), shop: { name: "Shop", phone: "" }, locale: "en", labels }));
    expect(screen.getByText("Deposit paid:")).toBeTruthy();
    expect(screen.getByText("−4.00 AZN")).toBeTruthy();
    expect(screen.getByText("Paid now:")).toBeTruthy();
    expect(screen.getByText("6.00 AZN")).toBeTruthy();
  });

  it("prints no deposit lines for a sale without a deposit", () => {
    render(React.createElement(ReceiptBody, { id: "r", sale: pickup(0), shop: { name: "Shop", phone: "" }, locale: "en", labels }));
    expect(screen.queryByText("Deposit paid:")).toBeNull();
    expect(screen.queryByText("Paid now:")).toBeNull();
  });
});
