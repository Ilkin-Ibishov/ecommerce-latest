// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import React from "react";
import { render, screen, cleanup, within } from "@testing-library/react";

const mocks = vi.hoisted(() => ({
  keys: ["money.view", "counter.view"] as string[],
  courierLimit: 200,
  couriers: [] as Array<{ courier_id: string; full_name: string; phone: string | null; balance?: number }>,
  heldByCourier: {} as Record<string, Array<{ order_id: string; due: number; delivered_at: string }>>,
  handovers: [] as Array<{
    id: string;
    status: "waiting_owner" | "confirmed" | "reopened";
    expected_cash: number;
    cash_amount: number;
    card_amount: number;
    courier: { id: string; full_name: string } | null;
  }>,
}));

vi.mock("@/lib/admin-fetch", () => ({
  adminJson: vi.fn(async (url: string) => {
    const { pathname } = new URL(url, "http://x");
    if (pathname.endsWith("/admin/couriers/cash")) return { items: mocks.couriers };
    if (pathname.endsWith("/orders-to-settle")) {
      const id = pathname.split("/")[3];
      return { items: mocks.heldByCourier[id] ?? [] };
    }
    if (pathname.endsWith("/admin/counter/debts")) return { open_debt: 0, cap_enabled: false, cap_amount: 0, items: [] };
    if (pathname.endsWith("/admin/counter/settings")) return { courier_debt_limit: mocks.courierLimit };
    if (pathname.endsWith("/admin/courier-handovers")) return { items: mocks.handovers };
    return { items: [] };
  }),
  AdminApiError: class extends Error {},
}));
vi.mock("@/lib/api", () => ({ apiUrl: (p: string) => `/api${p}` }));
vi.mock("wouter", () => ({
  Link: ({ children, href, className }: { children: React.ReactNode; href: string; className?: string }) =>
    React.createElement("a", { href, className }, children),
  useLocation: () => ["/admin/money/receivable", vi.fn()],
  useSearch: () => "",
}));
vi.mock("@/lib/hooks/useAdminRole", () => ({
  useAdminRole: () => ({ can: (key: string) => mocks.keys.includes(key), allows: () => false }),
}));
vi.mock("@/lib/i18n/context");

import { CardToCardCard } from "@/components/admin/money/CardToCardCard";
import type { MoneySummary } from "@/components/admin/money/money-api";
import { courierTerminalBreakdown, isCourierOverLimit } from "@/components/admin/money/receivable-data";
import ReceivablePage from "@/pages/admin/ReceivablePage";

const baseSummary = (overrides: Partial<MoneySummary> = {}): MoneySummary => ({
  revenue: 0,
  cogs: 0,
  gross_profit: 0,
  till: { sales: 0, revenue: 0, cogs: 0 },
  online: { orders: 0, goods: 0, delivery_fees: 0, cogs: 0 },
  returns: { returns: 0, goods: 0, delivery_fees: 0, cogs_back: 0 },
  refunds: {},
  expenses: {},
  expenses_total: 0,
  commission_actual: 0,
  commission_estimated: 0,
  net_profit: 0,
  lines_without_cost: 0,
  money_in: {},
  money_in_by_day: [],
  ...overrides,
});

beforeEach(() => {
  mocks.keys = ["money.view", "counter.view"];
  mocks.courierLimit = 200;
  mocks.couriers = [];
  mocks.heldByCourier = {};
  mocks.handovers = [];
});
afterEach(cleanup);

describe("CardToCardCard (#778)", () => {
  it("renders period total, 0-commission instant-in-bank hint, per-day sums, and refunds", () => {
    const summary = baseSummary({
      money_in: { cash: 80, card_to_card: 150.25 },
      refunds: { card_to_card: 20 },
      money_in_by_day: [
        { day: "2026-12-15", by_method: { card_to_card: 100.25, cash: 50 } },
        { day: "2026-12-14", by_method: { cash: 30 } },
        { day: "2026-12-13", by_method: { card_to_card: 50 } },
      ],
    });
    render(React.createElement(CardToCardCard, { summary }));
    expect(screen.getByText("Admin.Money.inCardToCard")).toBeTruthy();
    expect(screen.getByText("Admin.Money.cardToCardHint")).toBeTruthy();
    expect(screen.getByText("150.25 AZN")).toBeTruthy();
    expect(screen.getByText("100.25 AZN")).toBeTruthy();
    expect(screen.getByText("50.00 AZN")).toBeTruthy();
    expect(screen.getByText("Admin.Money.cardToCardRefunds")).toBeTruthy();
    expect(screen.getByText("-20.00 AZN")).toBeTruthy();
    expect(screen.getAllByRole("listitem")).toHaveLength(2);
  });

  it("renders empty state when no kartdan karta payments occurred", () => {
    render(React.createElement(CardToCardCard, { summary: baseSummary() }));
    expect(screen.getByText("0.00 AZN")).toBeTruthy();
    expect(screen.getByText("Admin.Money.cardToCardEmpty")).toBeTruthy();
  });
});

describe("ReceivablePage courier cash/card breakdown and debt limit (#778)", () => {
  it("shows cash vs terminal card breakdown and over-limit badge when debt > store limit", async () => {
    mocks.courierLimit = 150;
    mocks.couriers = [{ courier_id: "k-1", full_name: "Elvin", phone: null, balance: 175 }];
    mocks.heldByCourier = {
      "k-1": [{ order_id: "o-1", due: 60, delivered_at: "2026-12-20T10:00:00Z" }],
    };
    mocks.handovers = [
      {
        id: "h-1",
        status: "waiting_owner",
        expected_cash: 40,
        cash_amount: 40,
        card_amount: 25.5,
        courier: { id: "k-1", full_name: "Elvin" },
      },
    ];
    render(React.createElement(ReceivablePage));
    const couriers = await screen.findByRole("region", { name: /Admin\.MoneyV2\.recvCouriers/ });
    const elvinRow = within(couriers).getByText("Elvin").closest("li")!;
    expect(within(elvinRow).getByText(/Admin\.MoneyV2\.recvCashCardSplit/)).toBeTruthy();
    expect(within(elvinRow).getAllByText(/Admin\.MoneyV2\.recvCourierOverLimit/).length).toBeGreaterThan(0);
  });

  it("hides over-limit badge when courier debt <= store limit", async () => {
    mocks.courierLimit = 200;
    mocks.couriers = [{ courier_id: "k-1", full_name: "Elvin", phone: null, balance: 200 }];
    mocks.heldByCourier = {
      "k-1": [{ order_id: "o-1", due: 40, delivered_at: "2026-12-20T10:00:00Z" }],
    };
    render(React.createElement(ReceivablePage));
    const couriers = await screen.findByRole("region", { name: /Admin\.MoneyV2\.recvCouriers/ });
    expect(within(couriers).queryByText(/Admin\.MoneyV2\.recvCourierOverLimit/)).toBeNull();
  });

  it("does not show waiting_owner handover cash as receivable when courier has no unsettled orders", async () => {
    mocks.couriers = [{ courier_id: "k-2", full_name: "Kamran", phone: null, balance: 0 }];
    mocks.heldByCourier = {};
    mocks.handovers = [
      {
        id: "h-2",
        status: "waiting_owner",
        expected_cash: 100,
        cash_amount: 100,
        card_amount: 50,
        courier: { id: "k-2", full_name: "Kamran" },
      },
    ];
    render(React.createElement(ReceivablePage));
    const couriers = await screen.findByRole("region", { name: /Admin\.MoneyV2\.recvCouriers/ });
    const row = within(couriers).getByText("Kamran").closest("li")!;
    expect(within(row).getByText("0.00 AZN")).toBeTruthy();
    expect(within(row).queryByText("100.00 AZN")).toBeNull();
    expect(within(row).getByText(/Admin\.MoneyV2\.recvCashCardSplit/)).toBeTruthy();
  });

  it("computes limit and terminal breakdown helpers accurately", () => {
    expect(isCourierOverLimit(200, 200)).toBe(false);
    expect(isCourierOverLimit(200.01, 200)).toBe(true);
    const map = courierTerminalBreakdown([
      { id: "h-1", status: "waiting_owner", expected_cash: 10, cash_amount: 10, card_amount: 15.2, courier: { id: "c1", full_name: "A" } },
      { id: "h-2", status: "waiting_owner", expected_cash: 20, cash_amount: 20, card_amount: 4.8, courier: { id: "c1", full_name: "A" } },
      { id: "h-3", status: "reopened", expected_cash: 50, cash_amount: 50, card_amount: 50, courier: { id: "c1", full_name: "A" } },
    ]);
    expect(map.get("c1")).toEqual({ cash: 30, card: 20 });
  });
});
