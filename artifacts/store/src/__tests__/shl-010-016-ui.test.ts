// @vitest-environment jsdom
import { describe, it, expect, vi, beforeAll, beforeEach, afterEach } from "vitest";
import React from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, waitFor, screen, cleanup, act } from "@testing-library/react";
import { Router as WouterRouter } from "wouter";
import { memoryLocation } from "wouter/memory-location";

const mocks = vi.hoisted(() => ({
  adminFetchSpy: vi.fn(),
  adminJsonSpy: vi.fn(),
  getUserSpy: vi.fn(),
  usersQueryCount: 0,
}));

vi.mock("@/lib/supabase/client", () => ({
  createClient: () => ({
    auth: {
      getUser: mocks.getUserSpy,
      onAuthStateChange: () => ({ data: { subscription: { unsubscribe: vi.fn() } } }),
      signOut: vi.fn(),
    },
    from: (table: string) => {
      if (table === "users") {
        mocks.usersQueryCount += 1;
        return { select: () => ({ eq: () => ({ single: async () => ({ data: { role: "admin" }, error: null }) }) }) };
      }
      return { select: () => ({ eq: () => ({ single: async () => ({ data: null, error: null }) }) }) };
    },
  }),
  isSupabaseConfigured: () => true,
}));
vi.mock("@/lib/admin-fetch", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/admin-fetch")>()),
  adminFetch: mocks.adminFetchSpy,
  adminJson: mocks.adminJsonSpy,
}));
vi.mock("@/lib/api", () => ({ apiUrl: (p: string) => `/api${p}` }));
vi.mock("@/lib/i18n/context");
vi.mock("@/components/auth/LoginModal", () => ({ LoginModal: () => null }));
vi.mock("@/components/admin/LocaleSwitcher", () => ({ LocaleSwitcher: () => null }));
vi.mock("@/hooks/use-toast", () => ({ toast: vi.fn(), toastAdminError: vi.fn() }));
vi.mock("recharts", () => ({
  ResponsiveContainer: ({ children }: { children: React.ReactNode }) => React.createElement("div", null, children),
  LineChart: () => null, Line: () => null, XAxis: () => null, YAxis: () => null, CartesianGrid: () => null,
  Tooltip: () => null, PieChart: () => null, Pie: () => null, Cell: () => null, Legend: () => null, BarChart: () => null, Bar: () => null,
}));

import AdminLayout from "@/pages/admin/AdminLayout";
import DashboardPage from "@/pages/admin/DashboardPage";
import { useAdminRole } from "@/lib/hooks/useAdminRole";
import { EMPTY_KPIS } from "@/components/admin/dashboard/dashboard-summary";
import { jsonResponse as jsonRes } from "@/__tests__/helpers/http";

function RoleConsumerProbe() {
  const { isOwner, userId, loading } = useAdminRole();
  return React.createElement("div", { "data-testid": "role-probe" }, `${loading}:${isOwner}:${userId}`);
}

beforeAll(async () => {
  await import("@/pages/admin/admin-layout/AdminAuthedShell");
}, 30_000);

beforeEach(() => {
  vi.clearAllMocks();
  mocks.usersQueryCount = 0;
  mocks.getUserSpy.mockResolvedValue({ data: { user: { id: "admin-42" } }, error: null });
});
afterEach(() => cleanup());

describe("SHL-010 & SHL-016", () => {
  // NAV-1: the low-stock block left Today; its queue row and tile still read the live signals, never the legacy list.
  it("SHL-010: Today reads low stock from /signals and links its queue row to /admin/inventory?filter=low_stock", async () => {
    mocks.adminJsonSpy.mockResolvedValue(null);
    mocks.adminJsonSpy.mockResolvedValueOnce({
      kpis: EMPTY_KPIS,
      dailyRevenue: [],
      statusBreakdown: [],
      topProducts: [],
      revenueByCategory: [],
      recentOrders: [],
      lowStockProducts: [{ id: "old-id", title: "Legacy Under10 Item", stock: 8, image: null }],
    });
    mocks.adminFetchSpy.mockImplementation((url: string) => {
      if (url.includes("/signals/summary")) return Promise.resolve(jsonRes({ low_stock_count: 1, dead_stock_count: 0, reorder_suggestions_count: 0 }));
      if (url.includes("/signals/low-stock")) {
        return Promise.resolve(jsonRes({
          variants: [{ variant_id: "v-1", product_id: "p-sig", product_title: "Live Variant Item", variant_sku: "LV-1", available_quantity: 2, threshold: 4, status: "low" }],
        }));
      }
      return Promise.resolve(jsonRes({}));
    });

    const { hook } = memoryLocation({ path: "/admin" });
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      React.createElement(
        QueryClientProvider,
        { client: qc },
        React.createElement(WouterRouter, { hook, children: React.createElement(DashboardPage) }),
      ),
    );

    await waitFor(() => {
      expect(document.querySelector('a[href="/admin/inventory?filter=low_stock"]')).toBeTruthy();
    });
    expect(screen.queryByText("Legacy Under10 Item")).toBeNull();
    const tile = document.querySelector('a[href="/admin/inventory/reorder"]');
    expect(tile?.textContent).toContain("1");
  });

  it("SHL-016: AdminLayout shares role/userId via context and only refetches inbox count on auth or admin-inbox-changed", async () => {
    let inboxCalls = 0;
    // The sidebar pills (NAV-1) read /admin/inbox through adminJson.
    mocks.adminJsonSpy.mockResolvedValue({ needs_you: [] });
    mocks.adminFetchSpy.mockImplementation((url: string) => {
      if (url.includes("/admin/inbox/count")) {
        inboxCalls += 1;
        return Promise.resolve(jsonRes({ count: inboxCalls }));
      }
      return Promise.resolve(jsonRes({}));
    });

    const loc = memoryLocation({ path: "/admin/products", record: true });
    render(
      React.createElement(WouterRouter, { hook: loc.hook, children: React.createElement(AdminLayout, null, React.createElement(RoleConsumerProbe)) }),
    );

    await waitFor(
      () => {
        expect(screen.getByTestId("role-probe").textContent).toBe("false:true:admin-42");
        expect(inboxCalls).toBe(1);
      },
      { timeout: 5000 },
    );
    expect(mocks.usersQueryCount).toBe(1);

    await act(async () => {
      loc.navigate("/admin/orders");
      window.dispatchEvent(new Event("focus"));
    });
    await new Promise((r) => setTimeout(r, 20));
    expect(inboxCalls).toBe(1);

    await act(async () => {
      window.dispatchEvent(new Event("admin-inbox-changed"));
    });
    await waitFor(() => expect(inboxCalls).toBe(2));
  });
});
