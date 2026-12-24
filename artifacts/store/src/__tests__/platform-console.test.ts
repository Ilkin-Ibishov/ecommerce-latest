// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import React from "react";
import { render, fireEvent, screen, cleanup, waitFor, within } from "@testing-library/react";

/**
 * Platform console, board 44 "Platforma idarəsi" (design D): the store list with its side panel, the
 * waiting plan payment confirmed from the panel after one more ask, and the menu's current page.
 */
const mocks = vi.hoisted(() => ({ platformFetch: vi.fn() }));
vi.mock("@/lib/platform/fetch", () => ({ platformFetch: mocks.platformFetch }));
vi.mock("@/lib/i18n/context");

import { metricsOf, pendingFor, storeState } from "@/lib/platform/stores";
import { isCurrent } from "@/components/platform/PlatformShell";
import StoreDashboardPage from "@/pages/platform/StoreDashboardPage";
import type { PendingPlanInvoice } from "@/lib/platform/plan-payments";
import { jsonResponse as json } from "@/__tests__/helpers/http";

const invoice: PendingPlanInvoice = {
  id: "11111111-1111-4111-8111-111111111111",
  store_id: "shared-evim",
  plan: "business",
  billing_interval: "yearly",
  amount: "490",
  currency: "AZN",
  status: "claimed",
  claimed_at: "2027-01-02T09:00:00Z",
  created_at: "2027-01-01T09:00:00Z",
  stores: { slug: "evim" },
  store_name: "Evim",
};

const metrics = { order_count: 23, revenue_total: "1250.5", traffic_count: 400, quota_usage: {}, available: true };
const rows = [
  { id: "r-evim", name: "Evim", platform_status: "active", subscription_status: "trialing", plan: null, metrics },
  { id: "r-lumo", name: "Lumo", platform_status: "suspended", subscription_status: "active", plan: "business", metrics: { ...metrics, available: false } },
];

describe("platform console helpers", () => {
  it("shows a platform stop over the subscription state", () => {
    expect(storeState({ platform_status: "active", subscription_status: "trialing" })).toEqual({ key: "trialing", tone: "warning" });
    expect(storeState({ platform_status: "suspended", subscription_status: "active" })).toEqual({ key: "suspended", tone: "danger" });
    expect(storeState({ platform_status: "onboarding", subscription_status: "odd" }).tone).toBe("info");
  });

  it("reads nested metrics only when available", () => {
    expect(metricsOf(rows[0])?.order_count).toBe(23);
    expect(metricsOf(rows[1])).toBeNull();
    expect(metricsOf({ metrics: null })).toBeNull();
  });

  it("matches the waiting invoice by the shared store id", () => {
    expect(pendingFor([invoice], "shared-evim")?.id).toBe(invoice.id);
    expect(pendingFor([invoice], "other")).toBeNull();
    expect(pendingFor([invoice], null)).toBeNull();
  });

  it("marks Stores current on the store pages too", () => {
    expect(isCurrent("/platform", "/platform")).toBe(true);
    expect(isCurrent("/platform", "/platform/stores/abc")).toBe(true);
    expect(isCurrent("/platform", "/platform/plans")).toBe(false);
    expect(isCurrent("/platform/plans", "/platform/plans")).toBe(true);
  });
});

describe("StoreDashboardPage (board 44)", () => {
  let calls: Array<{ path: string; method: string }>;

  beforeEach(() => {
    calls = [];
    mocks.platformFetch.mockReset();
    mocks.platformFetch.mockImplementation(async (path: string, init?: RequestInit) => {
      calls.push({ path, method: init?.method ?? "GET" });
      if (path.startsWith("/platform/stores?")) return json({ data: rows, total: 2, page: 1, pageSize: 20 });
      if (path === "/platform/stores/r-evim")
        return json({ data: { ...rows[0], owner_email: "o@evim.az", owner_name: null, created_at: "2026-11-26T10:00:00Z", shared_store_id: "shared-evim" } });
      if (path.endsWith("status=claimed")) return json({ data: [invoice] });
      if (path.endsWith("status=open")) return json({ data: [] });
      if (path.endsWith("/confirm"))
        return json({ data: { id: invoice.id, plan: "business", period_start: "2027-01-02T00:00:00Z", period_end: "2028-01-02T00:00:00Z" } });
      return json({}, 404);
    });
  });
  afterEach(() => cleanup());

  it("lists the stores with state, nested metrics and the waiting count", async () => {
    render(React.createElement(StoreDashboardPage));
    const evim = await screen.findByRole("button", { name: /Evim/ });
    expect(evim.textContent).toContain("PlatformConsole.state.trialing");
    expect(evim.textContent).toContain("1\u00a0250.50 AZN");
    const lumo = screen.getByRole("button", { name: /Lumo/ });
    expect(lumo.textContent).toContain("PlatformConsole.state.suspended");
    expect(lumo.textContent).toContain("—");
  });

  it("opens the first store and confirms its payment after one more ask", async () => {
    render(React.createElement(StoreDashboardPage));
    const card = await screen.findByTestId("store-payment-card");
    fireEvent.click(within(card).getByText("PlatformConsole.payment.confirm"));
    expect(calls.some((c) => c.method === "POST")).toBe(false);
    fireEvent.click(within(card).getByText("Platform.planPayments.yesConfirm"));
    await waitFor(() =>
      expect(calls).toContainEqual({ path: `/platform/plan-invoices/${invoice.id}/confirm`, method: "POST" }),
    );
    expect((await screen.findByRole("status")).textContent).toContain("Platform.planPayments.confirmedNotice");
  });
});
