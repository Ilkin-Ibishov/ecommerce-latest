// @vitest-environment jsdom
// S4 WP1: the order detail's stock notices (AC 3, 6, 10), refused lines at delivery (AC 8) and the short items of a
// refused courier assignment (AC 5).
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import React from "react";
import { render, fireEvent, waitFor, screen, cleanup } from "@testing-library/react";
import OrderDetailPage from "@/pages/admin/OrderDetailPage";
import { orderStockNoticeKey } from "@/pages/admin/order-detail/stock-notice";
import { refusedLinesPayload } from "@/pages/admin/order-detail/RefusedLinesInput";
import { jsonResponse as json } from "@/__tests__/helpers/http";

const mocks = vi.hoisted(() => ({ adminFetchSpy: vi.fn(), orderRow: null as Record<string, unknown> | null }));

vi.mock("@/lib/admin-fetch", () => ({
  adminFetch: mocks.adminFetchSpy,
  adminJson: async (url: string) => ((await mocks.adminFetchSpy(url)) as Response).json(),
}));
vi.mock("@/lib/api", () => ({ apiUrl: (p: string) => `/api${p}` }));
// Error keys translate to a sentence, so the page shows the sentence and not the machine code.
vi.mock("@/lib/i18n/context", () => ({
  useI18n: () => ({ t: (k: string) => (k.includes(".err_") ? `sentence:${k}` : k), locale: "en" }),
}));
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
    from: () => ({ select: () => ({ eq: () => ({ single: async () => ({ data: mocks.orderRow, error: null }) }) }) }),
  }),
}));

const order = (status: string, extra: Record<string, unknown> = {}) => ({
  id: "ord-s4000001", status, customer_name: "Aysel", customer_phone: "+994501112233", delivery_address: "Baku",
  subtotal_azn: 30, discount_azn: 0, delivery_fee_azn: 5, total_azn: 35, created_at: new Date().toISOString(),
  order_items: [{ id: "item-1", quantity: 3, line_total: 30, product_title_snapshot: "Shirt" }], ...extra,
});

beforeEach(() => { vi.clearAllMocks(); mocks.orderRow = null; });
afterEach(() => cleanup());

describe("orderStockNoticeKey", () => {
  it("names what the change does to stock", () => {
    expect(orderStockNoticeKey({ status: "pending" }, "pending")).toBeNull();
    expect(orderStockNoticeKey({ status: "shipped" }, "delivered")).toBeNull();
    expect(orderStockNoticeKey({ status: "pending", stock_taken_at_placement: true }, "cancelled")).toBe("Admin.OrderDetail.cancelWarning");
    expect(orderStockNoticeKey({ status: "phone_verified" }, "cancelled")).toBe("Admin.OrderDetail.cancelReleaseWarning");
    expect(orderStockNoticeKey({ status: "preparing" }, "cancelled")).toBe("Admin.OrderDetail.cancelReleaseWarning");
    expect(orderStockNoticeKey({ status: "ready_for_dispatch" }, "cancelled")).toBe("Admin.OrderDetail.courierUnitsWarning");
    expect(orderStockNoticeKey({ status: "delivery_failed" }, "cancelled")).toBe("Admin.OrderDetail.courierUnitsWarning");
    expect(orderStockNoticeKey({ status: "shipped" }, "refused_at_delivery")).toBe("Admin.OrderDetail.courierUnitsWarning");
  });

  it("#775: handing over a pickup order asks for its payment, never the courier text", () => {
    expect(orderStockNoticeKey({ status: "ready_for_dispatch", is_pickup: true }, "delivered"))
      .toBe("Admin.OrderDesk.err_pickup_payment_required");
    expect(orderStockNoticeKey({ status: "ready_for_dispatch", is_pickup: false }, "shipped")).toBeNull();
  });

  it("sends only refused lines above zero", () => {
    expect(refusedLinesPayload({ a: "", b: "0", c: "2", d: "x" })).toEqual([{ item_id: "c", quantity: 2 }]);
  });
});

describe("OrderDetailPage, S4 stock steps", () => {
  it("sends the refused units with delivered", async () => {
    mocks.orderRow = order("shipped");
    mocks.adminFetchSpy.mockImplementation(async (url: string) => (url.includes("/status") ? json({ success: true }) : json([])));
    render(React.createElement(OrderDetailPage, { id: "ord-s4000001" }));
    const select = (await screen.findByRole("combobox")) as HTMLSelectElement;
    fireEvent.change(select, { target: { value: "delivered" } });
    fireEvent.change(screen.getByLabelText(/Admin\.OrderDetail\.refusedUnitsLabel/), { target: { value: "1" } });
    fireEvent.click(screen.getByRole("button", { name: "Admin.OrderDetail.saveStatus" }));
    await waitFor(() => {
      const call = mocks.adminFetchSpy.mock.calls.find(([url]) => String(url).includes("/status"));
      expect(JSON.parse(String(call?.[1]?.body))).toEqual({ status: "delivered", refused_lines: [{ item_id: "item-1", quantity: 1 }] });
    });
  });

  it("lists the short items when a courier assignment is refused", async () => {
    mocks.orderRow = order("phone_verified");
    mocks.adminFetchSpy.mockImplementation(async (url: string) =>
      url.includes("/status")
        ? json({ error: "short_on_hand", code: "ST070", items: [{ variant_id: "v1", sku: "S-1", title: "Shirt", on_hand: 1, needed: 3 }] }, 409)
        : json([]));
    render(React.createElement(OrderDetailPage, { id: "ord-s4000001" }));
    const select = (await screen.findByRole("combobox")) as HTMLSelectElement;
    fireEvent.change(select, { target: { value: "ready_for_dispatch" } });
    expect(screen.queryByLabelText(/Admin\.OrderDetail\.refusedUnitsLabel/)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Admin.OrderDetail.saveStatus" }));
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain("sentence:Admin.OrderDetail.err_short_on_hand");
    expect(alert.textContent).toContain("Admin.OrderDetail.shortOnHandItem");
  });
});
