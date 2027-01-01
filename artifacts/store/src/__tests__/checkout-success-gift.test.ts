// @vitest-environment jsdom
import { describe, it, expect, afterEach } from "vitest";
import React from "react";
import { render, cleanup, screen } from "@testing-library/react";
import { Router as WouterRouter } from "wouter";
import { memoryLocation } from "wouter/memory-location";
import { I18nProvider } from "@/lib/i18n/context";
import { CheckoutSuccess } from "@/components/storefront/checkout/CheckoutSuccess";

afterEach(cleanup);

type TestProps = Partial<React.ComponentProps<typeof CheckoutSuccess>>;

function renderSuccess(overrides: TestProps = {}) {
  const { hook } = memoryLocation({ path: "/az/checkout" });
  const props = {
    locale: "az",
    name: "Rauf Əliyev",
    phone: "+994501234567",
    orderId: "11111111-1111-4111-8111-111111111111",
    orderNumber: 1001,
    total: 35,
    fee: 5,
    ...overrides,
  };
  return render(
    React.createElement(WouterRouter, {
      hook,
      children: React.createElement(I18nProvider, {
        locale: "az",
        children: React.createElement(CheckoutSuccess, props),
      }),
    }),
  );
}

describe("CheckoutSuccess gift payment copy (#820)", () => {
  it("shows prepaid chip and instructions without cash-on-delivery words when sender pays", () => {
    const { container } = renderSuccess({ giftPayer: "sender", total: 35, fee: 5 });
    expect(screen.getByText("Qabaqcadan ödəniş: 35.00 AZN")).toBeTruthy();
    expect(
      screen.getByText("Təsdiq zəngində kartdan karta ödəməyi deyəcəyik. Ödənişdən sonra hədiyyə yola düşür."),
    ).toBeTruthy();
    expect(screen.getByText("Hədiyyə alana çatır")).toBeTruthy();
    expect(container.textContent).not.toMatch(/nağd|Çatdırılmada \d|kuryerə edirsiniz/);
  });

  it("shows the goods total chip when sender pays and delivery fee is null", () => {
    const { container } = renderSuccess({ giftPayer: "sender", total: 30, fee: null });
    expect(screen.getByText("Məhsulların məbləği: 30.00 AZN")).toBeTruthy();
    expect(screen.queryByText(/Qabaqcadan ödəniş:/)).toBeNull();
    expect(container.textContent).toContain("Sifarişi təsdiqləyərkən dəqiq məbləği bildiririk.");
    expect(container.textContent).not.toMatch(/nağd|Çatdırılmada \d|kuryerə edirsiniz/);
  });

  it("says the recipient pays the courier once when recipient pays", () => {
    const { container } = renderSuccess({ giftPayer: "recipient", total: 35, fee: 5 });
    expect(screen.getAllByText("Alan kuryerə nağd ödəyir.")).toHaveLength(1);
    expect(screen.getByText("Hədiyyə alana çatır")).toBeTruthy();
    expect(screen.getByText("Çatdırılmada 35.00 AZN")).toBeTruthy();
    expect(container.textContent).not.toMatch(/nağd ödəyəcəksiniz|kuryerə edirsiniz/);
  });

  it("says the delivery fee comes later when the recipient pays and the fee is null", () => {
    const { container } = renderSuccess({ giftPayer: "recipient", total: 30, fee: null });
    expect(screen.getByText("Məhsulların məbləği: 30.00 AZN")).toBeTruthy();
    expect(container.textContent).toContain("Sifarişi təsdiqləyərkən dəqiq məbləği bildiririk.");
    expect(container.textContent).not.toMatch(/Çatdırılmada \d/);
  });

  it("leaves a normal order unchanged", () => {
    renderSuccess({ giftPayer: null, total: 35, fee: 5 });
    expect(screen.getByText("Çatdırılmada 35.00 AZN")).toBeTruthy();
    expect(screen.getByText("Ödənişi kuryerə edirsiniz")).toBeTruthy();
    expect(screen.getByText(/Çatdırılmada 35\.00 AZN nağd ödəyəcəksiniz\./)).toBeTruthy();
  });
});
