// @vitest-environment jsdom
// S4 audit fixes at the till (docs/archive/audits/claude-s4-stock-flows-audit-orders-till.md):
// finding 2, a bundle added at the till carries the reserved and available units the bundles endpoint returns,
// so the reserved-units warning and confirm (AC 13) apply as for an item from the lookup;
// finding 7, a hold pick-up's receipt adds up to the agreed price and shows the deposit and the balance paid.
import { describe, it, expect, afterEach } from "vitest";
import React from "react";
import { render, screen, cleanup } from "@testing-library/react";
import { bundleCartLines } from "@/components/admin/counter/bundle-lines";
import { reservedTakes } from "@/components/admin/counter/till-checks";
import { ReceiptBody, type ReceiptSaleData } from "@/components/admin/counter/ReceiptBody";
import type { CounterBundle } from "@/components/admin/counter/types";

afterEach(cleanup);

let n = 0;
const key = () => `k${++n}`;
const bundle = (lines: CounterBundle["lines"]): CounterBundle => ({ id: "b1", name: "Gift set", bundle_price: 25, lines });

describe("S4 audit finding 2: a bundle at the till and reserved units", () => {
  it("takes reserved and available from the bundles endpoint", () => {
    const [a, b] = bundleCartLines(bundle([
      { variant_id: "vA", quantity: 1, title: "A", price: 10, on_hand: 1, track_stock: true, available: 0 },
      { variant_id: "vB", quantity: 2, title: "B", price: 10, on_hand: 5, track_stock: true, available: 5 },
    ]), key);
    expect([a.available, a.reserved_quantity, a.bundle_id]).toEqual([0, 1, "b1"]);
    expect([b.available, b.reserved_quantity, b.quantity]).toEqual([5, 0, 2]);
  });

  it("makes the till ask for the confirm when the bundle takes reserved units", () => {
    const lines = bundleCartLines(bundle([
      { variant_id: "vA", quantity: 1, title: "A", price: 10, on_hand: 1, track_stock: true, available: 0 },
    ]), key);
    expect(reservedTakes(lines)).toEqual([{ variant_id: "vA", title: "A", units: 1, quantity: 1 }]);
  });

  it("asks nothing when the bundle leaves reserved units alone, or for an item that tracks no stock", () => {
    expect(reservedTakes(bundleCartLines(bundle([
      { variant_id: "vA", quantity: 1, title: "A", price: 10, on_hand: 3, track_stock: true, available: 1 },
      { variant_id: "vS", quantity: 1, title: "Service", price: 5, on_hand: 0, track_stock: false, available: null },
    ]), key))).toEqual([]);
    const [s] = bundleCartLines(bundle([
      { variant_id: "vS", quantity: 1, title: "Service", price: 5, on_hand: 0, track_stock: false, available: null },
    ]), key);
    expect([s.available, s.reserved_quantity]).toEqual([null, 0]);
  });

  it("falls back to on hand when the endpoint sends no available", () => {
    const [a] = bundleCartLines(bundle([{ variant_id: "vA", quantity: 1, title: "A", price: 10, on_hand: 2 }]), key);
    expect([a.available, a.reserved_quantity]).toEqual([2, 0]);
  });
});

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
