// @vitest-environment jsdom
// Pul v2 Qazanc (docs/design-notes/pul-v2.md, canvas P4/P6): the period's profit as a number, a receipt and sentences,
// compared with the period before; no chart.
import { describe, it, expect, vi, afterEach } from "vitest";
import React from "react";
import { render, screen, cleanup, within, fireEvent } from "@testing-library/react";

const calls = vi.hoisted(() => ({ urls: [] as string[] }));
const summary = (revenue: number, cogs: number, expenses: Record<string, number>, commission: number) => {
  const total = Object.values(expenses).reduce((s, v) => s + v, 0);
  return { revenue, cogs, gross_profit: revenue - cogs, expenses, expenses_total: total, commission_actual: commission,
    commission_estimated: 0, net_profit: revenue - cogs - total - commission, lines_without_cost: 0,
    money_in: { cash: 3000, card: 905, debt: 350 }, money_in_by_day: [], till: { sales: 0, revenue: 0, cogs: 0 },
    online: { orders: 0, goods: 0, delivery_fees: 0, cogs: 0 }, returns: { returns: 0, goods: 0, delivery_fees: 0, cogs_back: 0 }, refunds: {} };
};
vi.mock("@/lib/admin-fetch", () => {
  const adminJson = vi.fn(async (url: string) => {
    calls.urls.push(url);
    const u = new URL(url, "http://x");
    if (u.pathname.endsWith("/admin/money/summary")) {
      return u.searchParams.get("from") === "2026-12-01"
        ? summary(11357.5, 5180, { rent: 800, packaging: 352.5 }, 70.37)
        : summary(10140, 4600, { rent: 800, packaging: 200 }, 60);
    }
    if (u.pathname.endsWith("/admin/margins")) {
      return { best_contributors: [{ variant_id: "v1", product_title: "Gül qutusu", gross_margin: 820 }],
        worst_contributors: [{ variant_id: "v2", product_title: "Şam", gross_margin: -24 }], variants: [], categories: [] };
    }
    return { items: [], expenses: [] };
  });
  return { adminJson, AdminApiError: class extends Error {} };
});
vi.mock("@/lib/api", () => ({ apiUrl: (p: string) => `/api${p}` }));
vi.mock("@/lib/supabase/client", () => ({ createClient: () => ({}) }));
vi.mock("wouter", () => ({
  Link: ({ children, href }: { children: React.ReactNode; href: string }) => React.createElement("a", { href }, children),
  useLocation: () => ["/admin/money/profit", vi.fn()],
  useSearch: () => "",
}));
vi.mock("@/lib/hooks/useAdminRole", () => ({ useAdminRole: () => ({ can: () => true, allows: () => true }) }));
vi.mock("@/lib/i18n/context");
vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-24T12:00:00Z") });
import ProfitPage from "@/pages/admin/ProfitPage";

afterEach(cleanup);

describe("Qazanc", () => {
  it("shows this month's profit, a receipt that adds up, the comparison and the products", async () => {
    render(React.createElement(ProfitPage));
    const receipt = await screen.findByRole("region", { name: "Admin.MoneyV2.wentTitle" });
    expect(within(receipt).getByText("11 357.50 AZN")).toBeTruthy();
    expect(within(receipt).getByText("-5 180.00 AZN")).toBeTruthy();
    expect(within(receipt).getByText("-1 152.50 AZN")).toBeTruthy();
    expect(within(receipt).getByText("-70.37 AZN")).toBeTruthy();
    expect(within(receipt).getByText("4 954.63 AZN")).toBeTruthy();
    // The month so far compares with the same days of last month.
    expect(calls.urls.some((u) => u.includes("from=2026-11-01&to=2026-11-24"))).toBe(true);
    const compare = screen.getByRole("region", { name: "Admin.MoneyV2.cmpTitle" });
    expect(within(compare).getAllByText("Admin.MoneyV2.cmpUp")).toHaveLength(3);
    expect(screen.getByText("Admin.MoneyV2.productsLoss")).toBeTruthy();
    expect(screen.queryByRole("img")).toBeNull();
  });

  it("asks for today's numbers when the owner taps Bu gün", async () => {
    render(React.createElement(ProfitPage));
    await screen.findByRole("region", { name: "Admin.MoneyV2.wentTitle" });
    fireEvent.click(screen.getByRole("button", { name: "Admin.MoneyV2.periodToday" }));
    expect(calls.urls.some((u) => u.includes("summary?from=2026-12-24&to=2026-12-24"))).toBe(true);
    expect(calls.urls.some((u) => u.includes("summary?from=2026-12-23&to=2026-12-23"))).toBe(true);
  });
});
