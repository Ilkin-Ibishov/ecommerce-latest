// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import fs from "node:fs";
import path from "node:path";
import React from "react";
import { render, fireEvent, waitFor, screen, cleanup } from "@testing-library/react";
import { Router as WouterRouter } from "wouter";
import { memoryLocation } from "wouter/memory-location";
import {
  fillDailyRevenueBuckets,
  buildStatusBuckets,
  type DashboardSummaryResponse,
} from "@/components/admin/dashboard/dashboard-summary";

const mocks = vi.hoisted(() => ({
  adminJson: vi.fn(),
  adminFetch: vi.fn(),
  toastAdminError: vi.fn(),
}));

vi.mock("@/lib/admin-fetch", () => ({
  adminJson: mocks.adminJson,
  adminFetch: mocks.adminFetch,
}));

vi.mock("@/hooks/use-toast", () => ({
  toastAdminError: mocks.toastAdminError,
  toast: vi.fn(),
}));

vi.mock("@/lib/i18n/context", () => ({
  useI18n: () => ({ t: (k: string) => k, locale: "en" }),
}));

// Recharts ResponsiveContainer relies on ResizeObserver/layout measurements not present in jsdom.
vi.mock("recharts", () => ({
  ResponsiveContainer: ({ children }: { children: React.ReactNode }) => React.createElement("div", null, children),
  LineChart: () => null,
  Line: () => null,
  XAxis: () => null,
  YAxis: () => null,
  CartesianGrid: () => null,
  Tooltip: () => null,
  PieChart: () => null,
  Pie: () => null,
  Cell: () => null,
  Legend: () => null,
  BarChart: () => null,
  Bar: () => null,
}));

import DashboardPage from "@/pages/admin/DashboardPage";

const h = React.createElement;

const DELIVERED_PLUS_CANCELLED_SUMMARY: DashboardSummaryResponse = {
  // 1 delivered (100 AZN) + 1 cancelled (50 AZN) → Revenue 100.00 AZN, AOV 100.00 AZN, Orders 2, Cancel rate 50%
  kpis: {
    revenueCurrent: 100,
    revenuePrev: 80,
    ordersCurrent: 2,
    ordersPrev: 1,
    revenueOrdersCurrent: 1,
    revenueOrdersPrev: 1,
    aovCurrent: 100,
    aovPrev: 80,
    pendingCurrent: 0,
    pendingPrev: 0,
    cancelledCurrent: 1,
    cancelledPrev: 0,
    customersCurrent: 1,
    customersPrev: 1,
    cancelRateCurrent: 50,
    cancelRatePrev: 0,
    couponUsageCurrent: 0,
  },
  dailyRevenue: [{ date: "2026-12-01", revenue: 100 }],
  statusBreakdown: [
    { status: "delivered", count: 1 },
    { status: "cancelled", count: 1 },
  ],
  topProducts: [
    { product_id: "prod-1", title: "Delivered Widget", units: 1, revenue: 100, image: null },
  ],
  revenueByCategory: [{ category_id: "cat-1", title: "Gadgets", revenue: 100 }],
  recentOrders: [],
  lowStockProducts: [],
};

beforeEach(() => {
  vi.clearAllMocks();
  mocks.adminJson.mockResolvedValue(DELIVERED_PLUS_CANCELLED_SUMMARY);
  mocks.adminFetch.mockResolvedValue(
    new Response(
      JSON.stringify({
        low_stock_count: 1,
        out_of_stock_count: 0,
        dead_stock_count: 0,
        reorder_suggestions_count: 0,
      }),
      { status: 200, headers: { "Content-Type": "application/json" } },
    ),
  );
});

afterEach(() => {
  cleanup();
});

describe("SHL-005 & SHL-006: dashboard summary helpers and SQL RPC contract", () => {
  it("fillDailyRevenueBuckets fills missing UTC days with 0 and formats DD/MM labels", () => {
    const from = new Date("2026-12-01T00:00:00.000Z");
    const to = new Date("2026-12-03T23:59:59.000Z");
    const filled = fillDailyRevenueBuckets(from, to, [
      { date: "2026-12-01", revenue: 100 },
      { date: "2026-12-03", revenue: 45.5 },
    ]);

    expect(filled).toEqual([
      { date: "01/12", revenue: 100 },
      { date: "02/12", revenue: 0 },
      { date: "03/12", revenue: 45.5 },
    ]);
  });

  it("buildStatusBuckets sorts descending by count and assigns known colors", () => {
    const buckets = buildStatusBuckets([
      { status: "cancelled", count: 2 },
      { status: "delivered", count: 5 },
    ]);
    expect(buckets[0].name).toBe("delivered");
    expect(buckets[0].value).toBe(5);
    expect(buckets[1].name).toBe("cancelled");
  });

  it("SQL migration excludes both cancelled and refused_at_delivery from revenue and top products", () => {
    const migrationPath = path.resolve(
      import.meta.dirname,
      "../../../../supabase/migrations/20261205120000_dashboard_summary_rpc.sql",
    );
    const sql = fs.readFileSync(migrationPath, "utf8");
    expect(sql).toContain("get_store_metrics_orders");
    expect(sql).toContain("get_dashboard_summary");
    expect(sql).toContain("'cancelled'::public.order_status, 'refused_at_delivery'::public.order_status");
    expect(sql).toContain("SECURITY INVOKER");
    expect(sql).toContain("REVOKE ALL ON FUNCTION public.get_dashboard_summary");
    expect(sql).toContain("REVOKE ALL ON FUNCTION public.get_store_metrics_orders");
  });
});

describe("SHL-005, SHL-006 & SHL-004: DashboardPage rendering and error feedback", () => {
  it("renders Revenue 100.00 AZN, AOV 100.00 AZN, and 2 total orders from SQL-aggregated endpoint", async () => {
    const { hook } = memoryLocation({ path: "/admin" });
    render(h(WouterRouter, { hook }, h(DashboardPage)));

    await waitFor(() => {
      expect(screen.getAllByText("100.00 AZN").length).toBeGreaterThanOrEqual(2);
    });
    expect(screen.getByText("Delivered Widget")).toBeTruthy();
    expect(screen.getByText("50.0%")).toBeTruthy();
    expect(mocks.adminJson).toHaveBeenCalledTimes(1);
    const [url] = mocks.adminJson.mock.calls[0] as [string];
    expect(url).toContain("/admin/dashboard/summary?");
  });

  it("shows error alert with Retry button and triggers toastAdminError when summary load fails", async () => {
    mocks.adminJson.mockRejectedValueOnce(new Error("Summary RPC failed"));

    const { hook } = memoryLocation({ path: "/admin" });
    render(h(WouterRouter, { hook }, h(DashboardPage)));

    await waitFor(() => {
      expect(screen.getByRole("alert")).toBeTruthy();
      expect(screen.getByText("Summary RPC failed")).toBeTruthy();
    });
    expect(mocks.toastAdminError).toHaveBeenCalledTimes(1);

    // Clicking Retry re-fetches and clears the error banner.
    mocks.adminJson.mockResolvedValueOnce(DELIVERED_PLUS_CANCELLED_SUMMARY);
    fireEvent.click(screen.getByRole("button", { name: "Admin.Common.retry" }));

    await waitFor(() => {
      expect(screen.queryByRole("alert")).toBeNull();
      expect(screen.getByText("Delivered Widget")).toBeTruthy();
    });
    expect(mocks.adminJson).toHaveBeenCalledTimes(2);
  });
});
