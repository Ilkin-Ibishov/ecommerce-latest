// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import React from "react";
import { render, screen, cleanup } from "@testing-library/react";
import { Router as WouterRouter } from "wouter";
import { memoryLocation } from "wouter/memory-location";
import { I18nProvider, type Locale } from "@/lib/i18n/context";
import { PriceText } from "@/components/storefront/product-card/PriceText";
import { CartLine } from "@/components/storefront/cart/CartLine";
import { CheckoutSummary } from "@/components/storefront/checkout/CheckoutSummary";
import { DealOfDayCard } from "@/components/storefront/home/DealOfDayCard";
import { OrderDetailsCard } from "@/components/storefront/order/OrderDetailsCard";

afterEach(cleanup);

function wrap(locale: Locale, ui: React.ReactNode) {
  const { hook } = memoryLocation({ path: `/${locale}/` });
  return render(
    React.createElement(WouterRouter, {
      hook,
      children: React.createElement(I18nProvider, { locale, children: ui }),
    }),
  );
}

describe("Storefront money formatting >= 1 000 AZN (#767)", () => {
  it.each<[Locale, string]>([
    ["az", "1\u00a0250.00 AZN-dən"],
    ["ru", "от 1\u00a0250.00 AZN"],
    ["en", "From 1\u00a0250.00 AZN"],
  ])("PriceText formats >= 1000 with no-break space in %s", (locale, expectedFrom) => {
    const { rerender } = wrap(locale, <PriceText price={1020} />);
    expect(screen.getByText("1\u00a0020.00 AZN")).toBeTruthy();

    const { hook } = memoryLocation({ path: `/${locale}/` });
    rerender(
      <WouterRouter hook={hook}>
        <I18nProvider locale={locale}>
          <PriceText price={1500} fromPrice={1250} />
        </I18nProvider>
      </WouterRouter>,
    );
    expect(screen.getByText(expectedFrom)).toBeTruthy();
  });

  it("CartLine formats unit price and line total >= 1000 with no-break space", () => {
    wrap(
      "en",
      <ul>
        <CartLine
          item={{ product_id: "p1", slug: "laptop", title: "Laptop", price: 1020, quantity: 2, image: null }}
          locale="en"
          index={0}
          onNavigate={vi.fn()}
          onQty={vi.fn()}
          onRemove={vi.fn()}
        />
      </ul>,
    );
    expect(screen.getByText("1\u00a0020.00 AZN")).toBeTruthy();
    expect(screen.getByText("2\u00a0040.00 AZN")).toBeTruthy();
  });

  it("CheckoutSummary formats subtotal, discount, line total, and grand total >= 1000 with no-break space", () => {
    wrap(
      "en",
      <CheckoutSummary
        items={[{ product_id: "p1", slug: "laptop", title: "Laptop", price: 1020, quantity: 1, image: null }]}
        onRemove={vi.fn()}
        subtotal={1020}
        discount={1000}
        deliveryValue={<span>Free</span>}
        totalLabel="Total"
        totalAmount={1020}
        coupon={null}
        submit={<button type="submit">Place order</button>}
      />,
    );
    expect(screen.getAllByText("1\u00a0020.00 AZN").length).toBeGreaterThanOrEqual(3);
    expect(screen.getByText("-1\u00a0000.00 AZN")).toBeTruthy();
  });

  it("DealOfDayCard formats >= 1000 sale and original price with no-break space", () => {
    wrap("en", <DealOfDayCard deal={{ slug: "laptop", price: 1020, original_price: 1500 }} locale="en" />);
    expect(screen.getByText("1\u00a0020.00 AZN")).toBeTruthy();
    expect(screen.getByText("1\u00a0500.00 AZN")).toBeTruthy();
  });

  it("OrderDetailsCard formats >= 1000 line total and order total with no-break space", () => {
    wrap(
      "en",
      <OrderDetailsCard
        feeKnown
        order={{
          customer_name: "Aysel",
          delivery_address: "Baku",
          total_azn: 2040,
          discount_azn: 0,
          delivery_fee_azn: 0,
          created_at: "2026-12-28T10:00:00Z",
          order_items: [
            { id: "i1", quantity: 2, product_title_snapshot: "Laptop", line_total: 2040 },
          ],
        }}
      />,
    );
    expect(screen.getAllByText("2\u00a0040.00 AZN").length).toBeGreaterThanOrEqual(2);
  });
});
