// @vitest-environment jsdom
// Pul v2 "Alınacaq pul" (docs/design-notes/pul-v2.md, canvas P3): couriers with what they hold and the step that brings it
// in, courier shortfalls, customers oldest first with a WhatsApp reminder; a seller sees couriers without amounts.
import { describe, it, expect, vi, afterEach } from "vitest";
import React from "react";
import { render, screen, cleanup, within } from "@testing-library/react";

const shop = vi.hoisted(() => ({ keys: [] as string[] }));
const day = 86_400_000;
vi.mock("@/lib/admin-fetch", () => {
  const adminJson = vi.fn(async (url: string) => {
    const { pathname } = new URL(url, "http://x");
    if (pathname.endsWith("/admin/couriers/cash")) {
      return { items: [
        { courier_id: "k-1", full_name: "Elvin", phone: null, balance: 0 },
        { courier_id: "k-2", full_name: "Kamran", phone: null, balance: 5.5 },
      ] };
    }
    if (pathname.endsWith("/admin/couriers/k-1/orders-to-settle")) {
      return { items: [{ order_id: "o-1", due: 30, delivered_at: new Date(Date.now() - 6 * day).toISOString() },
        { order_id: "o-2", due: 12.5, delivered_at: new Date(Date.now() - day).toISOString() }] };
    }
    if (pathname.endsWith("/orders-to-settle")) return { items: [] };
    if (pathname.endsWith("/admin/counter/debts")) {
      return { open_debt: 225, cap_enabled: true, cap_amount: 1000, items: [
        { customer_id: "c-1", name: "Aysel", phone: "0501234567", own_limit: null, effective_limit: 100, debt_total: 225, paid_total: 0,
          balance: 225, owed_since: new Date(Date.now() - 12 * day).toISOString(), overdue: false, last_sale_at: null },
      ] };
    }
    return { items: [] };
  });
  return { adminJson, AdminApiError: class extends Error {} };
});
vi.mock("@/lib/api", () => ({ apiUrl: (p: string) => `/api${p}` }));
vi.mock("wouter", () => ({
  Link: ({ children, href, className }: { children: React.ReactNode; href: string; className?: string }) =>
    React.createElement("a", { href, className }, children),
  useLocation: () => ["/admin/money/receivable", vi.fn()],
  useSearch: () => "",
}));
vi.mock("@/lib/hooks/useAdminRole", () => ({
  useAdminRole: () => ({ can: (key: string) => shop.keys.includes(key), allows: () => false }),
}));
vi.mock("@/lib/i18n/context");
import ReceivablePage from "@/pages/admin/ReceivablePage";

afterEach(cleanup);

describe("Alınacaq pul", () => {
  it("shows the owner what each courier holds, the shortfall and who owes, each with its step", async () => {
    shop.keys = ["money.view", "counter.view"];
    render(React.createElement(ReceivablePage));
    const couriers = await screen.findByRole("region", { name: /Admin\.MoneyV2\.recvCouriers/ });
    const elvin = within(couriers).getByText("Elvin").closest("li")!;
    expect(within(elvin).getByText("42.50 AZN")).toBeTruthy();
    expect(within(elvin).getByRole("link", { name: "Admin.MoneyV2.recvHandover" }).getAttribute("href")).toBe("/admin/cash/courier?courier=k-1");
    const shortfall = within(couriers).getByText("Admin.MoneyV2.recvShortage").closest("li")!;
    expect(within(shortfall).getByText("5.50 AZN")).toBeTruthy();
    expect(within(shortfall).getByText(/Kamran/)).toBeTruthy();

    const customers = screen.getByRole("region", { name: /Admin\.MoneyV2\.recvCustomers/ });
    const remind = within(customers).getByRole("link", { name: "Admin.MoneyV2.recvRemind" });
    expect(remind.getAttribute("href")).toMatch(/^https:\/\/wa\.me\/994501234567\?text=/);
    expect(within(customers).getByRole("link", { name: "Aysel" }).getAttribute("href")).toBe("/admin/counter/customers/c-1");
  });

  it("shows a seller the couriers to take money from, without amounts", async () => {
    shop.keys = ["counter.view"];
    render(React.createElement(ReceivablePage));
    const couriers = await screen.findByRole("region", { name: /Admin\.MoneyV2\.recvCouriers/ });
    expect(within(couriers).getAllByRole("link", { name: "Admin.MoneyV2.recvHandover" })).toHaveLength(2);
    expect(within(couriers).queryByText(/AZN/)).toBeNull();
  });
});
