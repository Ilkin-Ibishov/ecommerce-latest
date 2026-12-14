// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import React from "react";
import { render, fireEvent, waitFor, screen, cleanup } from "@testing-library/react";
import OrderDetailPage from "@/pages/admin/OrderDetailPage";

const mocks = vi.hoisted(() => ({
  adminFetchSpy: vi.fn(),
  orderRow: null as Record<string, unknown> | null,
}));

vi.mock("@/lib/admin-fetch", () => ({ adminFetch: mocks.adminFetchSpy }));
vi.mock("@/lib/api", () => ({ apiUrl: (p: string) => `/api${p}` }));
vi.mock("@/lib/i18n/context", () => ({ useI18n: () => ({ t: (k: string) => k, locale: "en" }) }));
vi.mock("wouter", () => ({
  Link: ({ children, href }: { children: React.ReactNode; href: string }) =>
    React.createElement("a", { href }, children),
}));
// S9: the page shows the owner's panels to the owner, and reads calls, transfers and marks.
vi.mock("@/lib/hooks/useAdminRole", () => ({
  useAdminRole: () => ({ role: "admin", userId: "u-owner", isAdmin: true, isStaff: false, loading: false }),
}));
vi.mock("@/lib/queries/order-desk", () => ({
  getOrderCalls: async () => [],
  getOrderTransfers: async () => [],
  getOrderMarks: async () => new Map(),
}));
vi.mock("@/lib/supabase/client", () => ({
  createClient: () => ({
    from: () => ({
      select: () => ({
        eq: () => ({
          single: async () => ({ data: mocks.orderRow, error: null }),
        }),
      }),
    }),
  }),
}));

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.orderRow = null;
});

afterEach(() => {
  cleanup();
});

describe("ORD-003: OrderDetailPage status transition select", () => {
  it("disables status select and offers no transitions on a cancelled order", async () => {
    mocks.orderRow = {
      id: "ord-12345678",
      status: "cancelled",
      customer_name: "Aysel",
      customer_phone: "+994501112233",
      delivery_address: "Baku",
      subtotal_azn: 50,
      discount_azn: 0,
      delivery_fee_azn: 5,
      total_azn: 55,
      created_at: new Date().toISOString(),
      order_items: [],
    };
    mocks.adminFetchSpy.mockResolvedValue(jsonResponse([]));

    render(React.createElement(OrderDetailPage, { id: "ord-12345678" }));
    const select = (await screen.findByRole("combobox")) as HTMLSelectElement;
    expect(select.disabled).toBe(true);
    expect(Array.from(select.options).map((o) => o.value)).toEqual(["cancelled"]);
  });

  it("offers only allowed next statuses on a pending order and surfaces API errors", async () => {
    mocks.orderRow = {
      id: "ord-pending1",
      status: "pending",
      customer_name: "Aysel",
      customer_phone: "+994501112233",
      delivery_address: "Baku",
      subtotal_azn: 50,
      discount_azn: 0,
      delivery_fee_azn: null,
      total_azn: 50,
      created_at: new Date().toISOString(),
      order_items: [],
    };
    mocks.adminFetchSpy.mockImplementation(async (url: string) => {
      if (url.includes("/status")) return jsonResponse({ error: "invalid_status_transition" }, 409);
      return jsonResponse([]);
    });

    render(React.createElement(OrderDetailPage, { id: "ord-pending1" }));
    const select = (await screen.findByRole("combobox")) as HTMLSelectElement;
    expect(select.disabled).toBe(false);
    expect(Array.from(select.options).map((o) => o.value)).toEqual(["pending", "phone_verified", "cancelled"]);

    // S4: an order placed after S4 holds its stock, so an early cancel releases the holds (was: restocks).
    fireEvent.change(select, { target: { value: "cancelled" } });
    expect(screen.getByText(/Admin\.OrderDetail\.cancelReleaseWarning/)).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Admin.OrderDetail.saveStatus" }));
    await waitFor(() => expect(screen.getByText("invalid_status_transition")).toBeTruthy());
  });
});
