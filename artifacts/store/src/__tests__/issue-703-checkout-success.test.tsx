// @vitest-environment jsdom
// #703: CheckoutSuccess scrolls to top on mount, shows delivery fee and total below items,
// and reuses the same customer-facing step names as OrderTrackingPage / StatusStepper.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import React from "react";
import { render, cleanup, screen, within } from "@testing-library/react";
import { Router as WouterRouter } from "wouter";
import { memoryLocation } from "wouter/memory-location";
import { I18nProvider } from "@/lib/i18n/context";
import { CheckoutSuccess } from "@/components/storefront/checkout/CheckoutSuccess";
import { HAPPY_PATH_STEPS, PICKUP_STEPS } from "@/lib/order-tracking/deriveStepStates";
import messages from "@/lib/i18n/messages";

type TestProps = Partial<React.ComponentProps<typeof CheckoutSuccess>>;

const SAMPLE_ITEMS = [
  { product_id: "p1", slug: "item-1", title: "Kofe", price: 67, image: null, quantity: 1 },
];

function renderSuccess(overrides: TestProps = {}, locale: "az" | "en" | "ru" = "az") {
  const { hook } = memoryLocation({ path: `/${locale}/checkout` });
  const props: React.ComponentProps<typeof CheckoutSuccess> = {
    locale,
    name: "Rauf Əliyev",
    phone: "+994501234567",
    orderId: "11111111-1111-4111-8111-111111111111",
    orderNumber: 1001,
    total: 72,
    fee: 5,
    items: SAMPLE_ITEMS,
    ...overrides,
  };
  return render(
    <WouterRouter hook={hook}>
      <I18nProvider locale={locale}>
        <CheckoutSuccess {...props} />
      </I18nProvider>
    </WouterRouter>,
  );
}

beforeEach(() => {
  vi.spyOn(window, "scrollTo").mockImplementation(() => {});
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("CheckoutSuccess (#703)", () => {
  it("scrolls the window to the top on mount", () => {
    renderSuccess();
    expect(window.scrollTo).toHaveBeenCalledWith(0, 0);
  });

  it("shows the delivery fee and total rows below the items list when fee > 0", () => {
    renderSuccess({ total: 72, fee: 5, items: SAMPLE_ITEMS });
    const itemsSection = screen.getByRole("region", { name: /Sifariş Məhsulları/ });
    expect(within(itemsSection).getByText("67.00 AZN")).toBeTruthy();
    expect(within(itemsSection).getByText("Çatdırılma")).toBeTruthy();
    expect(within(itemsSection).getByText("5.00 AZN")).toBeTruthy();
    expect(within(itemsSection).getByText("Ümumi Məbləğ")).toBeTruthy();
    expect(within(itemsSection).getByText("72.00 AZN")).toBeTruthy();
  });

  it("shows free delivery when fee is 0", () => {
    renderSuccess({ total: 67, fee: 0, items: SAMPLE_ITEMS });
    const itemsSection = screen.getByRole("region", { name: /Sifariş Məhsulları/ });
    expect(within(itemsSection).getByText("Çatdırılma")).toBeTruthy();
    expect(within(itemsSection).getByText("Pulsuz")).toBeTruthy();
    expect(within(itemsSection).getByText("Ümumi Məbləğ")).toBeTruthy();
    expect(within(itemsSection).getAllByText("67.00 AZN")).toHaveLength(2);
  });

  it("shows confirmation fallback and goods total when fee is null", () => {
    renderSuccess({ total: 67, fee: null, items: SAMPLE_ITEMS });
    const itemsSection = screen.getByRole("region", { name: /Sifariş Məhsulları/ });
    expect(within(itemsSection).getByText("Çatdırılma")).toBeTruthy();
    expect(within(itemsSection).getByText("Təsdiq zamanı bildirilir")).toBeTruthy();
    expect(within(itemsSection).getByText("Məhsulların məbləği")).toBeTruthy();
    expect(within(itemsSection).getAllByText("67.00 AZN")).toHaveLength(2);
  });

  it("omits delivery fee row for pickup orders and shows the order total", () => {
    renderSuccess({ isPickup: true, total: 67, fee: 0, items: SAMPLE_ITEMS });
    const itemsSection = screen.getByRole("region", { name: /Sifariş Məhsulları/ });
    expect(within(itemsSection).queryByText("Çatdırılma")).toBeNull();
    expect(within(itemsSection).getByText("Ümumi Məbləğ")).toBeTruthy();
    expect(within(itemsSection).getAllByText("67.00 AZN")).toHaveLength(2);
  });

  it("shows the coupon discount so the rows add up to the total", () => {
    renderSuccess({ total: 65, fee: 5, discount: 7, items: SAMPLE_ITEMS });
    const itemsSection = screen.getByRole("region", { name: /Sifariş Məhsulları/ });
    expect(within(itemsSection).getByText("67.00 AZN")).toBeTruthy();
    expect(within(itemsSection).getByText("Endirim")).toBeTruthy();
    expect(within(itemsSection).getByText("-7.00 AZN")).toBeTruthy();
    expect(within(itemsSection).getByText("5.00 AZN")).toBeTruthy();
    expect(within(itemsSection).getByText("65.00 AZN")).toBeTruthy();
  });

  it("shows the fee row for a paid pickup", () => {
    renderSuccess({ isPickup: true, total: 69, fee: 2, items: SAMPLE_ITEMS });
    const itemsSection = screen.getByRole("region", { name: /Sifariş Məhsulları/ });
    expect(within(itemsSection).getByText("Mağazadan götürmə")).toBeTruthy();
    expect(within(itemsSection).getByText("2.00 AZN")).toBeTruthy();
    expect(within(itemsSection).getByText("69.00 AZN")).toBeTruthy();
  });

  it("shows the same 5 delivery steps as StatusStepper with pending active", () => {
    renderSuccess({ isPickup: false });
    const nextSection = screen.getByRole("region", { name: "Bundan sonra nə olur?" });
    const items = within(nextSection).getAllByRole("listitem");
    const azOrderTracking = messages.az.OrderTracking as Record<string, string>;
    const expectedLabels = HAPPY_PATH_STEPS.map((s) => azOrderTracking[s.labelKey.split(".")[1]]);

    expect(items).toHaveLength(5);
    expectedLabels.forEach((label, i) => {
      expect(within(items[i]).getByText(label)).toBeTruthy();
    });
    expect(items[0].getAttribute("aria-current")).toBe("step");
    expect(items[1].getAttribute("aria-current")).toBeNull();
  });

  it("shows the same 4 pickup steps as StatusStepper with pickup hints", () => {
    renderSuccess({ isPickup: true, fee: 0, total: 67 });
    const nextSection = screen.getByRole("region", { name: "Bundan sonra nə olur?" });
    const items = within(nextSection).getAllByRole("listitem");
    const azOrderTracking = messages.az.OrderTracking as Record<string, string>;
    const expectedLabels = PICKUP_STEPS.map((s) => azOrderTracking[s.labelKey.split(".")[1]]);

    expect(items).toHaveLength(4);
    expectedLabels.forEach((label, i) => {
      expect(within(items[i]).getByText(label)).toBeTruthy();
    });
    expect(within(nextSection).getByText("Mağazadan götürə bilərsiniz")).toBeTruthy();
    expect(within(nextSection).getByText("Ödənişi mağazada edirsiniz")).toBeTruthy();
    expect(within(nextSection).queryByText("Göndərilib")).toBeNull();
  });
});
