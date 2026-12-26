// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import React from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, fireEvent, waitFor, screen, cleanup } from "@testing-library/react";
import { Router as WouterRouter } from "wouter";
import { memoryLocation } from "wouter/memory-location";
import { useAdminList, buildAdminListHref } from "@/lib/hooks/useAdminList";
import { getDateRange } from "@/lib/dashboard-date-range";
import { fillDailyRevenueBuckets, type DashboardSummaryResponse } from "@/components/admin/dashboard/dashboard-summary";
import { DataTable, type Column } from "@/components/admin/DataTable";
import { escapeCSV, buildCSVContent, UTF8_BOM } from "@/components/admin/CSVExportButton";

const mocks = vi.hoisted(() => ({
  adminJson: vi.fn(),
  adminFetch: vi.fn(),
  toastAdminError: vi.fn(),
}));
// The S15 getting-started checklist makes its own request; these tests count the dashboard's requests only.
vi.mock("@/components/admin/OnboardingChecklist", () => ({ OnboardingChecklist: () => null }));
vi.mock("@/lib/admin-fetch", () => ({ adminJson: mocks.adminJson, adminFetch: mocks.adminFetch }));
vi.mock("@/hooks/use-toast", () => ({ toastAdminError: mocks.toastAdminError, toast: vi.fn() }));
vi.mock("@/lib/i18n/context");
vi.mock("recharts", () => {
  const Box = ({ children }: { children?: React.ReactNode }) => React.createElement("div", null, children);
  return { ResponsiveContainer: Box, LineChart: Box, Line: Box, XAxis: Box, YAxis: Box, CartesianGrid: Box, Tooltip: Box, PieChart: Box, Pie: Box, Cell: Box, Legend: Box, BarChart: Box, Bar: Box };
});

import ReportsPage from "@/pages/admin/ReportsPage";

const h = React.createElement;

function makeSummary(revenueCurrent: number): DashboardSummaryResponse {
  return {
    kpis: { revenueCurrent, revenuePrev: 50, ordersCurrent: 1, ordersPrev: 1, revenueOrdersCurrent: 1, revenueOrdersPrev: 1, aovCurrent: revenueCurrent, aovPrev: 50, pendingCurrent: 0, pendingPrev: 0, cancelledCurrent: 0, cancelledPrev: 0, customersCurrent: 1, customersPrev: 1, cancelRateCurrent: 0, cancelRatePrev: 0, couponUsageCurrent: 0 },
    dailyRevenue: [], statusBreakdown: [], topProducts: [], revenueByCategory: [], recentOrders: [], lowStockProducts: [],
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.adminFetch.mockResolvedValue(new Response(JSON.stringify({ low_stock_count: 0, out_of_stock_count: 0, dead_stock_count: 0, reorder_suggestions_count: 0 }), { status: 200 }));
});

afterEach(() => cleanup());

describe("SHL-008: useAdminList URL state, clamping, and q sync", () => {
  it("preserves non-list params on pagination/search and clamps out-of-range page", async () => {
    expect(buildAdminListHref("/admin/users", "role=staff&status=active&q=ali&page=4", { page: 2 })).toBe("/admin/users?role=staff&status=active&q=ali&page=2");
    expect(buildAdminListHref("/admin/users", "role=staff&page=3", { q: "bob", page: 1 })).toBe("/admin/users?role=staff&q=bob");

    const { hook, history } = memoryLocation({ path: "/admin/users", searchPath: "role=staff&q=ali&page=9", record: true });
    function Harness() {
      const { page, search, searchInput, loading } = useAdminList<{ id: string }>({
        fetcher: async () => ({ rows: [{ id: "1" }], count: 40 }),
        basePath: "/admin/users",
        pageSize: 25,
      });
      return h("div", null, h("span", { "data-testid": "state" }, `${page}|${search}|${searchInput}|${loading}`));
    }
    const { rerender } = render(h(WouterRouter, { hook, children: h(Harness) }));
    await waitFor(() => expect(screen.getByTestId("state").textContent).toBe("2|ali|ali|false"));
    expect(history.at(-1)).toBe("/admin/users?role=staff&q=ali&page=2");

    // External navigation clearing ?q=ali must clear both searchInput and committed search
    const clean = memoryLocation({ path: "/admin/users", searchPath: "" });
    rerender(h(WouterRouter, { hook: clean.hook, children: h(Harness) }));
    await waitFor(() => expect(screen.getByTestId("state").textContent).toBe("1|||false"));
  });
});

describe("SHL-009: dashboard date range math and stale response guard", () => {
  it("produces exact day counts (no future day) for 7d, 30d, 90d and MTD compare for thisMonth", () => {
    const now = new Date(2026, 11, 5, 14, 30, 0); // 2026-12-05
    for (const [preset, expected] of [["7d", 7], ["30d", 30], ["90d", 90]] as const) {
      const r = getDateRange(preset, now);
      const buckets = fillDailyRevenueBuckets(r.from, r.to, []);
      expect(buckets).toHaveLength(expected);
      expect(buckets.at(-1)?.date).toBe("05/12");
    }

    const mtd = getDateRange("thisMonth", now);
    expect(fillDailyRevenueBuckets(mtd.from, mtd.to, [])).toHaveLength(5);
    expect(mtd.compareFrom.getMonth()).toBe(10);
    expect(mtd.compareFrom.getDate()).toBe(1);
    expect(mtd.compareTo.getMonth()).toBe(10);
    expect(mtd.compareTo.getDate()).toBe(5);

    // Clamps compareTo to Feb 28 when current day is Mar 31
    const mar31 = getDateRange("thisMonth", new Date(2026, 2, 31, 10, 0, 0));
    expect(mar31.compareTo.getMonth()).toBe(1);
    expect(mar31.compareTo.getDate()).toBe(28);
  });

  it("ignores stale async summary responses after rapid preset switching", async () => {
    let resolveSlow!: (v: DashboardSummaryResponse) => void;
    const slowPromise = new Promise<DashboardSummaryResponse>((res) => { resolveSlow = res; });
    mocks.adminJson
      .mockReturnValueOnce(slowPromise) // initial thisMonth (slow, ignores abort in test)
      .mockResolvedValueOnce(makeSummary(777)); // 7d (fast)

    const { hook } = memoryLocation({ path: "/admin" });
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(h(QueryClientProvider, { client: qc }, h(WouterRouter, { hook, children: h(ReportsPage) })));

    fireEvent.click(screen.getByRole("button", { name: "Admin.Dashboard.preset7d" }));
    await waitFor(() => expect(screen.getAllByText("777.00 AZN").length).toBeGreaterThanOrEqual(1));

    resolveSlow(makeSummary(999));
    await new Promise((r) => setTimeout(r, 10));
    expect(screen.getAllByText("777.00 AZN").length).toBeGreaterThanOrEqual(1);
    expect(screen.queryAllByText("999.00 AZN")).toHaveLength(0);
  });
});

describe("SHL-011: DataTable loading, error, and sortable header attributes", () => {
  const cols: Column<{ id: string; name: string }>[] = [
    { key: "name", header: "Name", cell: (r) => r.name, sortable: true },
    { key: "id", header: "ID", cell: (r) => r.id },
  ];

  it("renders initial loading state and dims rows on subsequent load", () => {
    const { container, rerender } = render(
      h(DataTable, { columns: cols, rows: [], loading: true, empty: h("tr"), getRowKey: (r: { id: string }) => r.id }),
    );
    expect(container.querySelector("table")?.getAttribute("aria-busy")).toBe("true");
    expect(screen.getByText("Admin.Common.loading")).toBeTruthy();

    rerender(
      h(DataTable, { columns: cols, rows: [{ id: "1", name: "Item" }], loading: true, empty: h("tr"), getRowKey: (r: { id: string }) => r.id }),
    );
    expect(container.querySelector("tbody")?.className).toContain("opacity-60");
    expect(screen.getByText("Item")).toBeTruthy();
  });

  it("renders error alert with retry and marks only truly sortable headers", () => {
    const onRetry = vi.fn();
    const { container, rerender } = render(
      h(DataTable, { columns: cols, rows: [], loading: false, error: "Boom", onRetry, empty: h("tr"), getRowKey: (r: { id: string }) => r.id }),
    );
    expect(screen.getByRole("alert")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Admin.Common.retry" }));
    expect(onRetry).toHaveBeenCalledTimes(1);

    // Without onSort, even col.sortable=true must NOT render sort button or aria-description
    expect(container.querySelectorAll('[aria-description="Admin.Common.sortable"]')).toHaveLength(0);
    expect(container.querySelectorAll("th[aria-sort]")).toHaveLength(0);

    // With onSort, only col.sortable=true gets the sort button + aria-description
    rerender(
      h(DataTable, { columns: cols, rows: [], loading: false, onSort: vi.fn(), empty: h("tr"), getRowKey: (r: { id: string }) => r.id }),
    );
    const ths = container.querySelectorAll("th");
    expect(ths[0].querySelector('button[aria-description="Admin.Common.sortable"]')).toBeTruthy();
    expect(ths[1].querySelector("button")).toBeNull();
    expect(ths[1].hasAttribute("aria-sort")).toBe(false);
  });
});

describe("SHL-012: CSV formula injection neutralization and UTF-8 BOM", () => {
  it("neutralizes formula prefixes before CSV quoting", () => {
    expect(escapeCSV("=1+1")).toBe("'=1+1");
    expect(escapeCSV("+cmd|' /C calc'!A0")).toBe("'+cmd|' /C calc'!A0");
    expect(escapeCSV("-42")).toBe("'-42");
    expect(escapeCSV("@SUM(A1)")).toBe("'@SUM(A1)");
    expect(escapeCSV("\tcmd")).toBe("'\tcmd");
    expect(escapeCSV("\rcmd")).toBe('"\'\rcmd"');
    expect(escapeCSV('=HYPERLINK("a","b")')).toBe('"\'=HYPERLINK(""a"",""b"")"');
  });

  it("prepends UTF-8 BOM and preserves Azerbaijani/Russian characters", () => {
    const csv = buildCSVContent(
      [{ title: "Əla çay — Чай", formula: "=1+1" }],
      [
        { key: "title", header: "Title" },
        { key: "formula", header: "Note" },
      ],
    );
    expect(csv.startsWith(UTF8_BOM)).toBe(true);
    expect(csv).toBe("\uFEFFTitle,Note\nƏla çay — Чай,'=1+1");
  });
});
