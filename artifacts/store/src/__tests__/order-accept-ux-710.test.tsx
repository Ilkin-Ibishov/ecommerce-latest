// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import React from "react";
import { render, fireEvent, waitFor, screen, cleanup } from "@testing-library/react";
import OrderDetailPage from "@/pages/admin/OrderDetailPage";
import { OrderStatusPanel } from "@/pages/admin/order-detail/OrderStatusPanel";
import { EMPTY_DELIVERY_WINDOW } from "@/lib/delivery-time";
import { jsonResponse } from "@/__tests__/helpers/http";

const mocks = vi.hoisted(() => ({
  adminFetchSpy: vi.fn(),
  navigateSpy: vi.fn(),
  orderRow: null as Record<string, unknown> | null,
}));

vi.mock("@/lib/admin-fetch", () => ({ adminFetch: mocks.adminFetchSpy }));
vi.mock("@/lib/api", () => ({ apiUrl: (p: string) => `/api${p}` }));
vi.mock("@/lib/i18n/context");
vi.mock("wouter", () => ({
  Link: ({ children, href, className }: { children: React.ReactNode; href: string; className?: string }) =>
    React.createElement("a", { href, className }, children),
  useLocation: () => ["/admin/orders/ord-pending1", mocks.navigateSpy],
}));
vi.mock("@/lib/hooks/useAdminRole", async () => {
  const { adminRoleFor } = await import("./helpers/admin-role");
  return { useAdminRole: () => adminRoleFor("admin", { userId: "u-owner" }) };
});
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
          maybeSingle: async () => ({ data: null, error: null }),
        }),
      }),
    }),
  }),
}));

beforeEach(() => {
  vi.clearAllMocks();
  mocks.orderRow = {
    id: "ord-pending1",
    status: "pending",
    is_pickup: false,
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
});

afterEach(() => {
  cleanup();
});

describe("Issue #710: Pending order accept UX & missing delivery fee warning", () => {
  it("shows upfront missing fee warning and Accept order button, then confirms with fee and window", async () => {
    const patchBodies: Array<Record<string, unknown>> = [];
    mocks.adminFetchSpy.mockImplementation(async (url: string, init?: RequestInit) => {
      if (url.includes("/status")) {
        patchBodies.push(JSON.parse(String(init?.body)));
        return jsonResponse({ status: "phone_verified", delivery_fee: 5, total: 55 });
      }
      return jsonResponse([]);
    });

    render(React.createElement(OrderDetailPage, { id: "ord-pending1" }));

    const acceptBtn = await screen.findByRole("button", { name: "Admin.OrderDetail.acceptOrder" });
    expect(screen.getByText("Admin.OrderDetail.acceptFeeMissingWarning")).toBeTruthy();

    fireEvent.click(acceptBtn);

    expect(await screen.findByText("Admin.OrderDetail.acceptOrderTitle")).toBeTruthy();
    const feeInputs = screen.getAllByLabelText(/Admin\.OrderDetail\.fieldDelivery/);
    const dialogFeeInput = feeInputs[feeInputs.length - 1] as HTMLInputElement;
    fireEvent.change(dialogFeeInput, { target: { value: "5" } });

    const dayInput = screen.getByLabelText("DeliveryTime.dayLabel") as HTMLInputElement;
    fireEvent.change(dayInput, { target: { value: "2099-12-25" } });

    fireEvent.click(screen.getByRole("button", { name: "Admin.OrderDetail.acceptConfirm" }));

    await waitFor(() => expect(patchBodies).toHaveLength(1));
    expect(patchBodies[0]).toEqual({
      status: "phone_verified",
      delivery_fee_azn: "5",
      delivery_window: { date: "2099-12-25", start: null, end: null },
    });

    await waitFor(() => expect(screen.queryByRole("button", { name: "Admin.OrderDetail.acceptOrder" })).toBeNull());
  });

  it("does not show fee input or send delivery_fee_azn when delivery_method_id is set", async () => {
    const patchBodies: Array<Record<string, unknown>> = [];
    mocks.orderRow = {
      ...mocks.orderRow,
      delivery_method_id: "dm-courier",
      delivery_fee_azn: 5,
      total_azn: 55,
    };
    mocks.adminFetchSpy.mockImplementation(async (url: string, init?: RequestInit) => {
      if (url.includes("/status")) {
        patchBodies.push(JSON.parse(String(init?.body)));
        return jsonResponse({ status: "phone_verified", delivery_fee: 5, total: 55 });
      }
      return jsonResponse([]);
    });

    render(React.createElement(OrderDetailPage, { id: "ord-pending1" }));

    const acceptBtn = await screen.findByRole("button", { name: "Admin.OrderDetail.acceptOrder" });
    expect(screen.queryByText("Admin.OrderDetail.acceptFeeMissingWarning")).toBeNull();

    fireEvent.click(acceptBtn);
    expect(await screen.findByText("Admin.OrderDetail.acceptOrderTitle")).toBeTruthy();

    // Only the side-panel fee input exists; the accept dialog does not render a second fee input.
    expect(screen.getAllByLabelText(/Admin\.OrderDetail\.fieldDelivery/)).toHaveLength(1);

    fireEvent.click(screen.getByRole("button", { name: "Admin.OrderDetail.acceptConfirm" }));
    await waitFor(() => expect(patchBodies).toHaveLength(1));
    expect(patchBodies[0]).toEqual({ status: "phone_verified" });
    expect(patchBodies[0]).not.toHaveProperty("delivery_fee_azn");
  });
});

describe("Issue #710: OrderStatusPanel unsaved changes guard", () => {
  it("warns on beforeunload and in-app navigation when status selection is unsaved", async () => {
    const order = { id: "ord-1", status: "pending", is_pickup: false, delivery_fee_azn: 5 };
    const noop = () => {};

    const { rerender } = render(
      React.createElement("div", null,
        React.createElement("a", { href: "/admin/orders" }, "Leave"),
        React.createElement(OrderStatusPanel, {
          order,
          canSetFee: true,
          canSetStatus: true,
          newStatus: "phone_verified",
          setNewStatus: noop,
          saving: false,
          saved: false,
          deliveryFeeInput: "5",
          setDeliveryFeeInput: noop,
          feeSaving: false,
          feeSaved: false,
          selectableStatuses: ["pending", "phone_verified", "cancelled"],
          isTerminalStatus: false,
          stockNoticeKey: null,
          handleSaveFee: noop,
          handleSaveStatus: noop,
          refused: {},
          setRefused: noop,
          cancelReason: "",
          setCancelReason: noop,
          windowInput: EMPTY_DELIVERY_WINDOW,
          setWindowInput: noop,
        }),
      ),
    );

    const unloadEvent = new Event("beforeunload", { cancelable: true });
    window.dispatchEvent(unloadEvent);
    expect(unloadEvent.defaultPrevented).toBe(true);

    fireEvent.click(screen.getByText("Leave"));
    expect(await screen.findByText("Admin.Common.unsavedChangesTitle")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Admin.Common.discard" }));
    expect(mocks.navigateSpy).toHaveBeenCalledWith("/admin/orders");

    rerender(
      React.createElement("div", null,
        React.createElement("a", { href: "/admin/orders" }, "Leave"),
        React.createElement(OrderStatusPanel, {
          order,
          canSetFee: true,
          canSetStatus: true,
          newStatus: "pending",
          setNewStatus: noop,
          saving: false,
          saved: false,
          deliveryFeeInput: "5",
          setDeliveryFeeInput: noop,
          feeSaving: false,
          feeSaved: false,
          selectableStatuses: ["pending", "phone_verified", "cancelled"],
          isTerminalStatus: false,
          stockNoticeKey: null,
          handleSaveFee: noop,
          handleSaveStatus: noop,
          refused: {},
          setRefused: noop,
          cancelReason: "",
          setCancelReason: noop,
          windowInput: EMPTY_DELIVERY_WINDOW,
          setWindowInput: noop,
        }),
      ),
    );

    const cleanUnload = new Event("beforeunload", { cancelable: true });
    window.dispatchEvent(cleanUnload);
    expect(cleanUnload.defaultPrevented).toBe(false);
  });
});
