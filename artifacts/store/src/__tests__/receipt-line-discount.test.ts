// @vitest-environment jsdom
// A line's own discount on the receipt: printed under its line, so the printed amounts add up to the total.
import { describe, it, expect, afterEach } from "vitest";
import React from "react";
import { render, cleanup } from "@testing-library/react";
import { ReceiptBody, type ReceiptLine, type ReceiptSaleData } from "@/components/admin/counter/ReceiptBody";

afterEach(cleanup);

const labels = {
  defaultTitle: "", salePrefix: "Satış", voidedSuffix: "", cashierLabel: "Kassir:", productFallback: "", discountLabel: "Endirim:",
  lineDiscountLabel: "Endirim", totalLabel: "CƏMİ", paymentMethodLabel: "Ödəniş:", paymentMethods: { cash: "Nağd" },
  thankYou: "Təşəkkürlər", currencyCode: "AZN",
};
const line = (line_no: number, title: string, quantity: number, charged_unit_price: number, net_line_total: number, over: Partial<ReceiptLine> = {}): ReceiptLine => ({
  line_no, quantity, charged_unit_price, net_line_total, discount_type: null, discount_value: null, line_discount: 0,
  product_variants: { sku: null, products: { product_translations: [{ lang_code: "az", title }] } }, ...over,
});
const sale = (owner_discount: number, total_amount: number, lines: ReceiptLine[]): ReceiptSaleData => ({
  sale_number: 1, sold_at: "2026-12-22T10:00:00Z", payment_method: "cash", status: "posted", bundle_discount: 0,
  owner_discount, total_amount, lines,
});
// Every printed row that has two columns, as [left, right].
const rows = (s: ReceiptSaleData) => {
  const { container } = render(React.createElement(ReceiptBody, { id: "r", sale: s, shop: { name: "", phone: "" }, locale: "az", labels }));
  return [...container.querySelectorAll("p.flex")].map((p) => [...p.children].map((c) => c.textContent));
};

describe("a line discount on the receipt", () => {
  it("AC-11: with a sale discount too, lines are gross and both discounts are printed", () => {
    expect(rows(sale(7, 120, [
      line(1, "Vaza", 1, 100, 94.49),
      line(2, "Şam", 3, 10, 25.51, { discount_type: "percent", discount_value: 10, line_discount: 3 }),
    ]))).toEqual([["1 × 100.00", "100.00"], ["3 × 10.00", "30.00"], ["Endirim 10%", "−3.00"], ["Endirim:", "−7.00"], ["CƏMİ", "120.00 AZN"]]);
  });

  it("without a sale discount only the discounted line is gross, and AZN has no percent", () => {
    expect(rows(sale(0, 30, [
      line(1, "Rezerv", 3, 3.33, 10),
      line(2, "Şam", 3, 10, 20, { discount_type: "amount", discount_value: 10, line_discount: 10 }),
    ]))).toEqual([["3 × 3.33", "10.00"], ["3 × 10.00", "30.00"], ["Endirim", "−10.00"], ["CƏMİ", "30.00 AZN"]]);
  });

  it("AC-16: a sale without line discounts, or one that rounds to 0.00, prints as before", () => {
    expect(rows(sale(0, 10, [line(1, "Rezerv", 3, 3.33, 10)]))).toEqual([["3 × 3.33", "10.00"], ["CƏMİ", "10.00 AZN"]]);
    expect(rows(sale(0, 0.1, [line(1, "Şam", 1, 0.1, 0.1, { discount_type: "percent", discount_value: 1 })])))
      .toEqual([["1 × 0.10", "0.10"], ["CƏMİ", "0.10 AZN"]]);
  });
});
