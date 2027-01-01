// @vitest-environment jsdom
// #701: errors show beside the status/fee controls, and delivery_fee_required highlights & focuses the fee input.
// #708: on narrow screens, OrderStatusPanel renders before the secondary order panels.
import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import React from "react";
import { render, screen, cleanup } from "@testing-library/react";
import { jsonResponse as json } from "@/__tests__/helpers/http";

const mocks = vi.hoisted(() => ({ adminFetchSpy: vi.fn(), orderRow: null as Record<string, unknown> | null }));
vi.mock("@/lib/admin-fetch", () => ({
  adminFetch: mocks.adminFetchSpy,
  adminJson: async (url: string) => ((await mocks.adminFetchSpy(url)) as Response).json(),
}));
vi.mock("@/lib/api", () => ({ apiUrl: (p: string) => `/api${p}` }));
vi.mock("@/lib/i18n/context", () => ({
  useI18n: () => ({ t: (k: string) => k, locale: "az" }),
}));
vi.mock("wouter");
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
    from: () => ({ select: () => ({ eq: () => ({ single: async () => ({ data: mocks.orderRow, error: null }) }) }) }),
  }),
}));

import { RadioCard } from "@/components/delivery/RadioCard";
import { OrderStatusPanel } from "@/pages/admin/order-detail/OrderStatusPanel";
import OrderDetailPage from "@/pages/admin/OrderDetailPage";
import { EMPTY_DELIVERY_WINDOW } from "@/lib/delivery-time";

beforeEach(() => {
  vi.clearAllMocks();
  mocks.orderRow = null;
  mocks.adminFetchSpy.mockImplementation(async () => json({}));
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("error visibility & mobile order layout (#701, #708)", () => {
  it("RadioCard exposes aria-invalid when invalid so checkout scroll-to-first-error catches it", () => {
    render(<RadioCard name="way" value="delivery" checked={false} onChange={() => {}} invalid title="Delivery" />);
    expect(screen.getByRole("radio").getAttribute("aria-invalid")).toBe("true");
  });

  it("OrderStatusPanel renders status error beside save button and focuses fee input on feeRequiredError", () => {
    const scrollIntoView = vi.fn();
    Element.prototype.scrollIntoView = scrollIntoView;
    render(
      <OrderStatusPanel
        order={{ status: "phone_verified", is_pickup: false, order_items: [] }}
        canSetFee
        canSetStatus
        newStatus="ready_for_dispatch"
        setNewStatus={() => {}}
        saving={false}
        saved={false}
        deliveryFeeInput=""
        setDeliveryFeeInput={() => {}}
        feeSaving={false}
        feeSaved={false}
        selectableStatuses={["phone_verified", "ready_for_dispatch"]}
        isTerminalStatus={false}
        stockNoticeKey={null}
        refused={{}}
        setRefused={() => {}}
        cancelReason=""
        setCancelReason={() => {}}
        windowInput={EMPTY_DELIVERY_WINDOW}
        setWindowInput={() => {}}
        handleSaveFee={() => {}}
        handleSaveStatus={() => {}}
        statusError="Admin.OrderDetail.err_delivery_fee_required"
        feeRequiredError
      />,
    );
    const fee = screen.getByPlaceholderText("0.00") as HTMLInputElement;
    expect(fee.getAttribute("aria-invalid")).toBe("true");
    expect(document.activeElement).toBe(fee);
    expect(scrollIntoView).toHaveBeenCalled();
    expect(screen.getByRole("alert").textContent).toContain("Admin.OrderDetail.err_delivery_fee_required");
  });

  it("OrderDetailPage puts OrderStatusPanel before OrderCallsPanel on phone viewports", async () => {
    vi.stubGlobal("matchMedia", () => ({
      matches: false,
      media: "(min-width: 1024px)",
      addEventListener: () => {},
      removeEventListener: () => {},
    }));
    mocks.orderRow = {
      id: "ord-mob-1", status: "pending", customer_name: "Aysel", customer_phone: "+994501112233",
      delivery_address: "Baku", subtotal_azn: 50, discount_azn: 0, delivery_fee_azn: null, total_azn: 50,
      created_at: new Date().toISOString(), order_items: [],
    };
    mocks.adminFetchSpy.mockImplementation(async () => json([]));
    render(<OrderDetailPage id="ord-mob-1" />);
    const statusHeading = await screen.findByText("Admin.OrderDetail.sectionUpdateStatus");
    // #943: the calls panel also has a fold line with the same words; the heading is the panel itself.
    const callsHeading = screen.getByRole("heading", { name: "Admin.OrderDesk.callsTitle" });
    const pos = statusHeading.compareDocumentPosition(callsHeading);
    expect(pos & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });
});
