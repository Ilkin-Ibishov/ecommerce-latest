// @vitest-environment jsdom
// #711: the courier panel says that assigning makes the order ready to dispatch, explains a missing courier choice on
// an order with no delivery method, and offers "yourself" in the reassign hint only when self-delivery is on.
import { describe, it, expect, vi, afterEach } from "vitest";
import React from "react";
import { render, screen, cleanup } from "@testing-library/react";

vi.mock("@/lib/i18n/context", () => ({ useI18n: () => ({ t: (k: string) => k, locale: "az" }) }));
vi.mock("@/lib/hooks/useAdminRole", () => ({ useAdminRole: () => ({ userId: "u-owner", can: () => true }) }));
vi.mock("@/lib/admin-fetch", () => ({
  adminFetch: vi.fn(),
  adminJson: (url: string) =>
    Promise.resolve(url.endsWith("/admin/couriers") ? [{ id: "c1", name: "Rauf", phone: null, open_orders: 0 }] : { enabled: false }),
}));
let selfEnabled = false;
vi.mock("@/components/admin/delivery/useCourierReassign", () => ({
  useCourierReassign: () => ({ couriers: [], selfEnabled, orders: null, busy: false, error: null, loadOrders: vi.fn(), move: vi.fn() }),
}));

import { OrderCourierPanel } from "@/pages/admin/order-detail/OrderCourierPanel";
import { CourierReassignPanel } from "@/components/admin/delivery/CourierReassignPanel";

const base = { id: "o1", city: "Bakı", delivery_method_name: "Kuryer", is_pickup: false, delivery_kind: "own" };
const noop = () => {};

afterEach(cleanup);

describe("courier assignment clarity (#711)", () => {
  it("says that choosing a courier on a confirmed order makes it ready to dispatch", async () => {
    render(<OrderCourierPanel order={{ ...base, status: "phone_verified" }} onChanged={noop} />);
    expect(await screen.findByText("Admin.Delivery.assignMakesReady")).toBeTruthy();
  });

  it("shows no such hint once the order is already ready to dispatch", async () => {
    render(<OrderCourierPanel order={{ ...base, status: "ready_for_dispatch", courier_id: "c1", carrier_user_id: "c1" }} onChanged={noop} />);
    expect(await screen.findByText("Admin.Delivery.reassign")).toBeTruthy();
    expect(screen.queryByText("Admin.Delivery.assignMakesReady")).toBeNull();
  });

  it("explains a missing courier choice when the order has no delivery method", () => {
    render(<OrderCourierPanel order={{ ...base, delivery_method_name: null, status: "phone_verified" }} onChanged={noop} />);
    expect(screen.getByText("Admin.Delivery.noMethodPickHere")).toBeTruthy();
    cleanup();
    render(<OrderCourierPanel order={{ ...base, delivery_method_name: null, status: "preparing" }} onChanged={noop} />);
    expect(screen.getByText("Admin.Delivery.noMethodOld")).toBeTruthy();
    cleanup();
    render(<OrderCourierPanel order={{ ...base, delivery_method_name: null, status: "phone_verified", stock_taken_at_placement: true }} onChanged={noop} />);
    expect(screen.getByText("Admin.Delivery.noMethodOld")).toBeTruthy();
  });

  it("stays hidden for a pickup or a finished order with no method", () => {
    const { container } = render(<OrderCourierPanel order={{ ...base, delivery_method_name: null, is_pickup: true, status: "phone_verified" }} onChanged={noop} />);
    expect(container.textContent).toBe("");
    cleanup();
    const done = render(<OrderCourierPanel order={{ ...base, delivery_method_name: null, status: "delivered" }} onChanged={noop} />);
    expect(done.container.textContent).toBe("");
  });

  it("offers the owner in the reassign hint only when self-delivery is on", () => {
    selfEnabled = false;
    render(<CourierReassignPanel />);
    expect(screen.getByText("Admin.Delivery.reassignHintCourier")).toBeTruthy();
    cleanup();
    selfEnabled = true;
    render(<CourierReassignPanel />);
    expect(screen.getByText("Admin.Delivery.reassignHint")).toBeTruthy();
  });
});
