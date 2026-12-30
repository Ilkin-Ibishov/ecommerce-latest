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

const noop = () => {};
const baseStatusPanelProps = (overrides: Partial<React.ComponentProps<typeof OrderStatusPanel>> = {}) => ({
  order: { id: "ord-1", status: "pending", is_pickup: false, delivery_fee_azn: 5 },
  canSetFee: true, canSetStatus: true, newStatus: "pending", setNewStatus: noop,
  saving: false, saved: false, deliveryFeeInput: "5", setDeliveryFeeInput: noop,
  feeSaving: false, feeSaved: false, selectableStatuses: ["pending", "phone_verified", "cancelled"],
  isTerminalStatus: false, stockNoticeKey: null, handleSaveFee: noop, handleSaveStatus: noop,
  refused: {}, setRefused: noop, cancelReason: "", setCancelReason: noop,
  windowInput: EMPTY_DELIVERY_WINDOW, setWindowInput: noop,
  ...overrides,
});

beforeEach(() => {
  vi.clearAllMocks();
  mocks.orderRow = {
    id: "ord-pending1", status: "pending", is_pickup: false,
    customer_name: "Aysel", customer_phone: "+994501112233", delivery_address: "Baku",
    subtotal_azn: 50, discount_azn: 0, delivery_fee_azn: null, total_azn: 50,
    created_at: new Date().toISOString(), order_items: [],
  };
});

afterEach(() => cleanup());

describe("Issue #710: Pending order accept UX & missing delivery fee warning", () => {
  it("shows missing fee warning in panel & dialog, and confirms with fee and window", async () => {
    const patchBodies: Array<Record<string, unknown>> = [];
    mocks.adminFetchSpy.mockImplementation(async (url: string, init?: RequestInit) => {
      if (url.includes("/status")) {
        patchBodies.push(JSON.parse(String(init?.body)));
        return jsonResponse({ status: "phone_verified", delivery_fee: 5, total: 55 });
      }
      return jsonResponse([]);
    });

    render(React.createElement(OrderDetailPage, { id: "ord-pending1" }));
    fireEvent.click(await screen.findByRole("button", { name: "Admin.OrderDetail.acceptOrder" }));
    expect(await screen.findByText("Admin.OrderDetail.acceptOrderTitle")).toBeTruthy();
    expect(screen.getAllByText("Admin.OrderDetail.acceptFeeMissingWarning")).toHaveLength(2);

    const feeInputs = screen.getAllByLabelText(/Admin\.OrderDetail\.fieldDelivery/);
    fireEvent.change(feeInputs[feeInputs.length - 1], { target: { value: "5" } });
    fireEvent.change(screen.getByLabelText("DeliveryTime.dayLabel"), { target: { value: "2099-12-25" } });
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
    mocks.orderRow = { ...mocks.orderRow, delivery_method_id: "dm-courier", delivery_fee_azn: 5, total_azn: 55 };
    mocks.adminFetchSpy.mockImplementation(async (url: string, init?: RequestInit) => {
      if (url.includes("/status")) {
        patchBodies.push(JSON.parse(String(init?.body)));
        return jsonResponse({ status: "phone_verified", delivery_fee: 5, total: 55 });
      }
      return jsonResponse([]);
    });

    render(React.createElement(OrderDetailPage, { id: "ord-pending1" }));
    fireEvent.click(await screen.findByRole("button", { name: "Admin.OrderDetail.acceptOrder" }));
    expect(await screen.findByText("Admin.OrderDetail.acceptOrderTitle")).toBeTruthy();
    expect(screen.getAllByLabelText(/Admin\.OrderDetail\.fieldDelivery/)).toHaveLength(1);

    fireEvent.click(screen.getByRole("button", { name: "Admin.OrderDetail.acceptConfirm" }));
    await waitFor(() => expect(patchBodies).toHaveLength(1));
    expect(patchBodies[0]).toEqual({ status: "phone_verified" });
  });

  it("validates invalid fee (-1 and 5.555) upfront and keeps dialog open on 409 or network error", async () => {
    let mode: "409" | "network" = "409";
    mocks.adminFetchSpy.mockImplementation(async (url: string) => {
      if (!url.includes("/status")) return jsonResponse([]);
      if (mode === "network") throw new Error("offline");
      return jsonResponse({ error: "invalid_status_transition" }, 409);
    });

    render(React.createElement(OrderDetailPage, { id: "ord-pending1" }));
    fireEvent.click(await screen.findByRole("button", { name: "Admin.OrderDetail.acceptOrder" }));
    await screen.findByText("Admin.OrderDetail.acceptOrderTitle");
    const dialogFee = screen.getAllByLabelText(/Admin\.OrderDetail\.fieldDelivery/).at(-1) as HTMLInputElement;
    const submitBtn = () => screen.getByRole("button", { name: "Admin.OrderDetail.acceptConfirm" });

    for (const badFee of ["-1", "5.555"]) {
      fireEvent.change(dialogFee, { target: { value: badFee } });
      fireEvent.submit(submitBtn().closest("form")!);
      expect(await screen.findByText("Admin.OrderDetail.err_invalid_fee")).toBeTruthy();
      expect(mocks.adminFetchSpy.mock.calls.filter(([u]) => String(u).includes("/status"))).toHaveLength(0);
    }

    fireEvent.change(dialogFee, { target: { value: "5" } });
    fireEvent.submit(submitBtn().closest("form")!);
    expect(await screen.findByText("invalid_status_transition")).toBeTruthy();
    expect(screen.getByText("Admin.OrderDetail.acceptOrderTitle")).toBeTruthy();

    mode = "network";
    fireEvent.submit(submitBtn().closest("form")!);
    expect(await screen.findByText("Admin.Common.networkError")).toBeTruthy();
    expect(screen.getByText("Admin.OrderDetail.acceptOrderTitle")).toBeTruthy();
  });
});

describe("Issue #710: OrderStatusPanel unsaved changes guard", () => {
  it("warns on beforeunload and in-app navigation when status selection is unsaved", async () => {
    const { rerender } = render(
      React.createElement("div", null,
        React.createElement("a", { href: "/admin/orders" }, "Leave"),
        React.createElement(OrderStatusPanel, baseStatusPanelProps({ newStatus: "phone_verified" })),
      ),
    );
    const dirtyUnload = new Event("beforeunload", { cancelable: true });
    window.dispatchEvent(dirtyUnload);
    expect(dirtyUnload.defaultPrevented).toBe(true);

    fireEvent.click(screen.getByText("Leave"));
    expect(await screen.findByText("Admin.Common.unsavedChangesTitle")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Admin.Common.discard" }));
    expect(mocks.navigateSpy).toHaveBeenCalledWith("/admin/orders");

    rerender(
      React.createElement("div", null,
        React.createElement("a", { href: "/admin/orders" }, "Leave"),
        React.createElement(OrderStatusPanel, baseStatusPanelProps({ newStatus: "pending" })),
      ),
    );
    const cleanUnload = new Event("beforeunload", { cancelable: true });
    window.dispatchEvent(cleanUnload);
    expect(cleanUnload.defaultPrevented).toBe(false);
  });
});
