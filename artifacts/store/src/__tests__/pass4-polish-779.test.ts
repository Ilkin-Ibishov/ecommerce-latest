// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import React from "react";
import { render, screen, waitFor, cleanup } from "@testing-library/react";

const mocks = vi.hoisted(() => ({ adminJson: vi.fn() }));
vi.mock("@/lib/admin-fetch", () => ({ adminJson: mocks.adminJson, adminFetch: vi.fn() }));
vi.mock("@/lib/api", () => ({ apiUrl: (p: string) => `/api${p}` }));
vi.mock("@/lib/hooks/useAdminRole", () => ({ useAdminRole: () => ({ can: () => false }) }));

import ruDelivery from "@/lib/i18n/messages/ru/admin/delivery";
import ruDeliverySlots from "@/lib/i18n/messages/ru/admin/delivery-slots";
import ruStoreDelivery from "@/lib/i18n/messages/ru/delivery";
import ruSales from "@/lib/i18n/messages/ru/admin/sales";
import ruShell from "@/lib/i18n/messages/ru/admin/shell";
import { getT } from "@/lib/i18n/messages";
import { I18nProvider } from "@/lib/i18n/context";
import { pluralKey, ruPluralForm } from "@/lib/i18n/plural";
import { buildQueue } from "@/pages/admin/dashboard/queue-items";
import { returnLineTitle } from "@/lib/returns";
import ReturnPage from "@/pages/admin/ReturnPage";
import { CheckoutSummary } from "@/components/storefront/checkout/CheckoutSummary";

afterEach(() => {
  cleanup();
  mocks.adminJson.mockReset();
});

describe("Issue #779 Pass 4 i18n / UI polish", () => {
  it("fixes RU dative, weekday preposition, and pluralization grammar", () => {
    expect(ruDelivery.Delivery.reassignOpen).toBe("Передать заказы курьеру");
    expect(ruDeliverySlots.DeliveryClosedDays.affected).not.toMatch(/^На \{day\}/);
    expect(ruStoreDelivery.DeliveryTime.scheduledFor).not.toMatch(/^На \{day\}/);

    expect(ruPluralForm(1)).toBe("one");
    expect(ruPluralForm(21)).toBe("one");
    expect(ruPluralForm(2)).toBe("few");
    expect(ruPluralForm(4)).toBe("few");
    expect(ruPluralForm(22)).toBe("few");
    expect(ruPluralForm(0)).toBe("many");
    expect(ruPluralForm(5)).toBe("many");
    expect(ruPluralForm(11)).toBe("many");
    expect(ruPluralForm(14)).toBe("many");

    const agedKeys = {
      one: "Admin.Orders.agedHoldsTotalOne",
      few: "Admin.Orders.agedHoldsTotalFew",
      many: "Admin.Orders.agedHoldsTotal",
    };
    expect(pluralKey("ru", 1, agedKeys)).toBe("Admin.Orders.agedHoldsTotalOne");
    expect(pluralKey("ru", 3, agedKeys)).toBe("Admin.Orders.agedHoldsTotalFew");
    expect(pluralKey("ru", 11, agedKeys)).toBe("Admin.Orders.agedHoldsTotal");
    expect(pluralKey("en", 1, agedKeys)).toBe("Admin.Orders.agedHoldsTotalOne");
    expect(pluralKey("en", 2, agedKeys)).toBe("Admin.Orders.agedHoldsTotal");
    expect(pluralKey("az", 1, agedKeys)).toBe("Admin.Orders.agedHoldsTotal");

    expect(ruSales.Orders.agedHoldsTotalOne).toContain("заказ держит");
    expect(ruSales.Orders.agedHoldsTotalFew).toContain("заказа держат");
    expect(ruSales.Orders.agedHoldsTotal).toContain("заказов держат");
    expect(ruShell.Shell.todayAgedHoldsOne).toContain("заказ держит");
    expect(ruShell.Shell.todayAgedHoldsFew).toContain("заказа держат");
    expect(ruShell.Shell.todayAgedHolds).toContain("заказов держат");

    const tRu = getT("ru");
    const emptyKpis = {
      revenue: 0, orderCount: 0, avgOrderValue: 0,
      pendingCount: 0, pendingCurrent: 0, cancelledCount: 0,
      newCustomers: 0, couponUses: 0,
    };
    expect(buildQueue(tRu, emptyKpis, [], null, [], 1, "ru").find((i) => i.id === "aged-order-holds")?.title).toBe("1 заказ держит товар дольше 48 ч");
    expect(buildQueue(tRu, emptyKpis, [], null, [], 3, "ru").find((i) => i.id === "aged-order-holds")?.title).toBe("3 заказа держат товар дольше 48 ч");
    expect(buildQueue(tRu, emptyKpis, [], null, [], 11, "ru").find((i) => i.id === "aged-order-holds")?.title).toBe("11 заказов держат товар дольше 48 ч");
  });

  it("falls back to product and variant title on return detail when SKU is null", async () => {
    expect(returnLineTitle({ product_title: "Köynək", variant_title: "M · Ağ", sku: null })).toBe("Köynək · M · Ağ");
    expect(returnLineTitle({ product_title: "Köynək", variant_title: "Köynək", sku: null })).toBe("Köynək");
    expect(returnLineTitle({ product_title: "Köynək", variant_title: null, sku: null })).toBe("Köynək");
    expect(returnLineTitle({ product_title: null, variant_title: null, sku: "SKU-42" })).toBe("SKU-42");
    expect(returnLineTitle({ product_title: null, variant_title: null, sku: null })).toBe("—");

    mocks.adminJson.mockResolvedValue({
      id: "ret-1",
      return_number: 7,
      source: "order",
      sale_id: null,
      sale_number: null,
      order_id: "ord-1",
      order_number: 1001,
      status: "posted",
      refund_total: 40,
      fee_refund: 0,
      order_method: "cash",
      note: null,
      created_by: "user-1",
      created_at: "2026-12-20T10:00:00Z",
      reject_reason: null,
      lines: [
        {
          id: "line-1",
          line_no: null,
          order_item_id: "oi-1",
          sku: null,
          product_title: "Qış gödəkcəsi",
          variant_title: "L · Qara",
          quantity: 1,
          reason: "change_of_mind",
          refund_amount: 40,
        },
      ],
      refunds: [{ method: "cash", amount: 40 }],
    });

    render(
      React.createElement(
        I18nProvider,
        { locale: "az", includeAdmin: true, children: React.createElement(ReturnPage, { id: "ret-1" }) },
      ),
    );
    await waitFor(() => expect(screen.getByText(/Qış gödəkcəsi · L · Qara/)).toBeTruthy());
    expect(screen.queryByText(/^— × 1/)).toBeNull();
  });

  it("keeps CheckoutSummary grid tracks and labels min-w-0 to avoid 935px left-edge clipping", () => {
    const { container } = render(
      React.createElement(I18nProvider, {
        locale: "az",
        children: React.createElement(CheckoutSummary, {
          items: [{ productId: "p1", title: "Test Item", price: 50, quantity: 1 }],
          onRemove: vi.fn(),
          subtotal: 50,
          discount: 5,
          deliveryValue: "Pulsuz",
          totalLabel: "Cəmi",
          totalAmount: 45,
          coupon: null,
          submit: React.createElement("button", { type: "submit" }, "Sifariş ver"),
        }),
      }),
    );

    const aside = container.querySelector("aside");
    expect(aside?.className).toContain("min-w-0");
    const gridWrapper = aside?.querySelector("[id]");
    expect(gridWrapper?.className).toContain("grid-cols-[minmax(0,1fr)]");
    expect(gridWrapper?.className).toContain("min-w-0");
    expect(screen.getByText("Ara cəm").className).toContain("min-w-0");
    expect(screen.getByText("Endirim").className).toContain("min-w-0");
    expect(screen.getByText("Çatdırılma").className).toContain("min-w-0");
  });
});
