// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import React from "react";
import { render, screen, cleanup } from "@testing-library/react";
import AdminOrdersPage from "@/pages/admin/OrdersPage";

const mocks = vi.hoisted(() => ({
  rows: [] as Array<Record<string, unknown>>,
}));

vi.mock("@/lib/i18n/context", () => ({
  useI18n: () => ({ t: (k: string) => (k === "DeliveryTime.asap" ? "Tez" : k), locale: "az" }),
}));
vi.mock("wouter", () => ({
  Link: ({ children, href, className }: { children: React.ReactNode; href: string; className?: string }) =>
    React.createElement("a", { href, className }, children),
  useLocation: () => ["/admin/orders", vi.fn()],
  useSearch: () => "",
}));
vi.mock("@/lib/supabase/client", () => ({ createClient: () => ({}) }));
vi.mock("@/lib/hooks/useAdminRole", async () => {
  const { adminRoleFor } = await import("./helpers/admin-role");
  return { useAdminRole: () => adminRoleFor("admin", { userId: "u-owner" }) };
});
vi.mock("@/lib/hooks/useAdminList", () => ({
  useAdminList: () => ({
    rows: mocks.rows,
    count: mocks.rows.length,
    loading: false,
    error: null,
    refetch: vi.fn(),
    page: 1,
    totalPages: 1,
    search: "",
    searchInput: "",
    setSearchInput: vi.fn(),
  }),
}));
vi.mock("@/lib/queries/orders", () => ({ getOrders: vi.fn(), ordersHref: () => "/admin/orders" }));
vi.mock("@/lib/queries/order-desk", () => ({
  getOrderMarks: async () => new Map(),
  getOrderGiftFlags: async () => new Map(),
}));
vi.mock("@/components/admin/sell-ui/useOrdersExport", () => ({
  useOrdersExport: () => ({ exporting: false, exportCsv: vi.fn() }),
}));

beforeEach(() => {
  vi.clearAllMocks();
});
afterEach(() => cleanup());

describe("Issue #710: OrdersPage ASAP day badge", () => {
  it("shows ASAP day badge when promised_to is set and omits it when no date is present", () => {
    mocks.rows = [
      {
        id: "ord-asap-day",
        status: "pending",
        customer_name: "Aysel",
        customer_phone: "+994501112233",
        delivery_address: "Baku",
        delivery_fee_azn: 5,
        total_azn: 55,
        created_at: "2026-12-24T10:00:00Z",
        delivery_time_choice: "asap",
        promised_from: null,
        promised_to: "2026-12-25",
      },
      {
        id: "ord-asap-nodate",
        status: "pending",
        customer_name: "Leyla",
        customer_phone: "+994509998877",
        delivery_address: "Baku",
        delivery_fee_azn: 5,
        total_azn: 40,
        created_at: "2026-12-24T10:00:00Z",
        delivery_time_choice: "asap",
        promised_from: null,
        promised_to: null,
      },
    ];

    render(React.createElement(AdminOrdersPage));

    expect(screen.getAllByText("Tez · 25 dekabr").length).toBeGreaterThan(0);
    expect(screen.queryByText("Tez")).toBeNull();
  });
});
