// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import React from "react";
import { render, fireEvent, waitFor, screen, cleanup } from "@testing-library/react";
import OrderDetailPage from "@/pages/admin/OrderDetailPage";
import { jsonResponse } from "@/__tests__/helpers/http";

const mocks = vi.hoisted(() => ({
  adminFetchSpy: vi.fn(),
  orderRow: null as Record<string, unknown> | null,
  cancellation: null as Record<string, unknown> | null,
}));

vi.mock("@/lib/admin-fetch", () => ({ adminFetch: mocks.adminFetchSpy }));
vi.mock("@/lib/api", () => ({ apiUrl: (p: string) => `/api${p}` }));
vi.mock("@/lib/i18n/context");
vi.mock("wouter");
// S9: the page shows the owner's panels to the owner, and reads calls, transfers and marks.
vi.mock("@/lib/hooks/useAdminRole", async () => { const { adminRoleFor } = await import("./helpers/admin-role"); return { useAdminRole: () => adminRoleFor("admin", { userId: "u-owner" }) }; });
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
          maybeSingle: async () => ({ data: mocks.cancellation, error: null }),
        }),
      }),
    }),
  }),
}));

beforeEach(() => {
  vi.clearAllMocks();
  mocks.orderRow = null;
  mocks.cancellation = null;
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

    // #497 (BR-16): a cancel waits for its reason, which goes with the request.
    const save = screen.getByRole("button", { name: "Admin.OrderDetail.saveStatus" }) as HTMLButtonElement;
    expect(save.disabled).toBe(true);
    fireEvent.change(screen.getByLabelText("Admin.OrderDetail.cancelReasonLabel"), { target: { value: " Duplicate order " } });
    expect(save.disabled).toBe(false);
    fireEvent.click(save);
    await waitFor(() => expect(screen.getByText("invalid_status_transition")).toBeTruthy());
    const call = mocks.adminFetchSpy.mock.calls.find(([url]) => String(url).includes("/status"));
    expect(JSON.parse(String((call?.[1] as RequestInit).body))).toEqual({ status: "cancelled", cancel_reason: "Duplicate order" });
  });

  it("#497: shows the owner why and by whom a cancelled order was cancelled", async () => {
    mocks.orderRow = {
      id: "ord-cancel1", status: "cancelled", customer_name: "Aysel", customer_phone: "+994501112233",
      delivery_address: "Baku", subtotal_azn: 50, discount_azn: 0, delivery_fee_azn: 5, total_azn: 55,
      created_at: new Date().toISOString(), order_items: [],
    };
    mocks.cancellation = { reason: "Customer refused on the phone", cancelled_by_role: "owner" };
    mocks.adminFetchSpy.mockImplementation(async () => jsonResponse([]));
    render(React.createElement(OrderDetailPage, { id: "ord-cancel1" }));
    expect(await screen.findByText(/Admin\.OrderDetail\.cancelledWhy/)).toBeTruthy();
  });
});
