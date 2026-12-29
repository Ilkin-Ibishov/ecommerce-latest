// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import React from "react";
import { render, fireEvent, screen, cleanup, waitFor } from "@testing-library/react";
import NewOrderPage from "@/pages/admin/NewOrderPage";
import { OrderCallsPanel } from "@/pages/admin/order-detail/OrderCallsPanel";
import { OrderTransfersPanel, parseAzn } from "@/pages/admin/order-detail/OrderTransfersPanel";
import { OrderMarkBadges } from "@/components/admin/order-desk/OrderMarkBadges";
import { addVariantLine, linesSubtotal, type DeskLine } from "@/components/admin/order-desk/OrderLinesEditor";
import { MODULES, canOpen } from "@/pages/admin/admin-layout/modules";
import { legacyAccess } from "@/lib/admin-access";
import { jsonResponse as json } from "@/__tests__/helpers/http";

const mocks = vi.hoisted(() => ({ adminFetchSpy: vi.fn(), navigateSpy: vi.fn() }));

vi.mock("@/lib/admin-fetch", async () => {
  const { adminJsonOver } = await import("./helpers/http");
  return { adminFetch: mocks.adminFetchSpy, adminJson: adminJsonOver(mocks.adminFetchSpy) };
});
vi.mock("@/lib/api", () => ({ apiUrl: (p: string) => `/api${p}` }));
vi.mock("@/lib/i18n/context");
vi.mock("wouter", () => ({
  Link: ({ children, href }: { children: React.ReactNode; href: string }) => React.createElement("a", { href }, children),
  useLocation: () => ["/admin/orders/new", mocks.navigateSpy],
}));

const LOOKUP_ITEM = {
  variant_id: "11111111-1111-4111-8111-111111111111",
  product_id: "22222222-2222-4222-8222-222222222222",
  sku: "TS-RED-M",
  title: "Köynək",
  image: null,
  options: [{ name: "Rəng", value: "Qırmızı" }],
  price: 25,
  on_hand: 5,
  available: 4,
  reserved_quantity: 0,
  pack_quantity: 1,
  reservations: [],
};

beforeEach(() => {
  vi.clearAllMocks();
});
afterEach(() => cleanup());

describe("S9 new order page", () => {
  it("asks for the required fields before sending anything", async () => {
    render(React.createElement(NewOrderPage));
    fireEvent.click(screen.getByRole("button", { name: "Admin.OrderDesk.save" }));
    expect(await screen.findByText("Admin.OrderDesk.fillRequired")).toBeTruthy();
    expect(mocks.adminFetchSpy).not.toHaveBeenCalled();
  });

  it("shows the server's fee on total_changed, then saves with it under the same key and opens the order", async () => {
    const bodies: Array<{ body: Record<string, unknown>; key: string | undefined }> = [];
    mocks.adminFetchSpy.mockImplementation(async (url: string, init?: RequestInit) => {
      if (url.includes("/admin/counter/lookup")) return json({ matched_by: "search", items: [LOOKUP_ITEM] });
      const headers = (init?.headers ?? {}) as Record<string, string>;
      bodies.push({ body: JSON.parse(String(init?.body)), key: headers["Idempotency-Key"] });
      return bodies.length === 1
        ? json({ error: "total_changed", subtotal: 50, discount: 0, delivery_fee: 3, total: 53 }, 409)
        : json({ order_id: "33333333-3333-4333-8333-333333333333", total: 53, delivery_fee: 3, customer_linked: true }, 201);
    });
    render(React.createElement(NewOrderPage));
    fireEvent.change(screen.getByLabelText(/Admin.OrderDesk.customerName/), { target: { value: "Aysel" } });
    fireEvent.change(screen.getByLabelText(/Admin.OrderDesk.customerPhone/), { target: { value: "+994501112233" } });
    fireEvent.change(screen.getByLabelText(/Admin.OrderDesk.address/), { target: { value: "Bakı, Nizami 5" } });
    fireEvent.change(screen.getByLabelText("Admin.OrderDesk.searchLabel"), { target: { value: "köynək" } });
    fireEvent.click(await screen.findByRole("button", { name: "Admin.OrderDesk.add" }, { timeout: 2000 }));
    fireEvent.change(screen.getByLabelText("Admin.OrderDesk.quantity"), { target: { value: "2" } });

    fireEvent.click(screen.getByRole("button", { name: "Admin.OrderDesk.save" }));
    expect(await screen.findByText("Admin.OrderDesk.feeCheck")).toBeTruthy();
    expect(bodies[0].body).toMatchObject({
      source: "phone",
      customer_name: "Aysel",
      items: [{ product_id: LOOKUP_ITEM.product_id, variant_id: LOOKUP_ITEM.variant_id, quantity: 2 }],
      displayed_total: 50,
    });
    expect(bodies[0].body).not.toHaveProperty("displayed_delivery_fee");

    fireEvent.click(screen.getByRole("button", { name: "Admin.OrderDesk.saveWithTotals" }));
    await waitFor(() => expect(mocks.navigateSpy).toHaveBeenCalledWith("/admin/orders/33333333-3333-4333-8333-333333333333?linked=1"));
    expect(bodies[1].body).toMatchObject({ displayed_total: 50, displayed_delivery_fee: 3 });
    expect(bodies[1].key).toBeTruthy();
    expect(bodies[1].key).toBe(bodies[0].key);
  });
});

describe("S9 calls panel", () => {
  it("offers confirm only on an answered call for a waiting order, and sends it", async () => {
    const logCall = vi.fn(async () => ({ ok: true as const, message: "ok" }));
    render(React.createElement(OrderCallsPanel, { status: "pending", calls: [], canLog: true, logCall }));
    fireEvent.click(screen.getByLabelText("Admin.OrderDesk.confirmOrder"));
    fireEvent.click(screen.getByRole("button", { name: "Admin.OrderDesk.logCall" }));
    await waitFor(() => expect(logCall).toHaveBeenCalledWith("answered", "", true));

    cleanup();
    render(React.createElement(OrderCallsPanel, { status: "phone_verified", calls: [], canLog: true, logCall }));
    expect(screen.queryByLabelText("Admin.OrderDesk.confirmOrder")).toBeNull();

    cleanup();
    render(React.createElement(OrderCallsPanel, { status: "delivered", calls: [], canLog: true, logCall }));
    expect(screen.queryByRole("button", { name: "Admin.OrderDesk.logCall" })).toBeNull();
  });

  it("shows both date and time for logged calls (#710)", () => {
    const logCall = vi.fn(async () => ({ ok: true as const, message: "ok" }));
    const created = new Date(2026, 11, 24, 14, 35, 0).toISOString();
    render(React.createElement(OrderCallsPanel, {
      status: "pending",
      calls: [{ id: "c1", outcome: "answered", note: "Təsdiqlədi", created_at: created, called_by: "u1" }],
      canLog: false,
      logCall,
    }));
    expect(screen.getByText("24.12.2026 14:35")).toBeTruthy();
  });
});

describe("S9 transfers panel", () => {
  const transfer = {
    id: "t1", amount: 20, note: null, created_at: "2026-12-14T10:00:00Z", recorded_by: "u1", voided_at: null, void_reason: null,
  };

  it("reads amounts in qəpik only", () => {
    expect(parseAzn("12,50")).toBe(12.5);
    expect(parseAzn("12.5")).toBe(12.5);
    expect(parseAzn("12.555")).toBeNull();
    expect(parseAzn("0")).toBeNull();
    expect(parseAzn("abc")).toBeNull();
  });

  it("lets a seller record but not void, and asks the owner for a reason", async () => {
    const recordTransfer = vi.fn(async () => ({ ok: true as const, message: "ok" }));
    const voidTransfer = vi.fn(async () => ({ ok: true as const, message: "ok" }));
    const props = { status: "phone_verified", transfers: [transfer], recordTransfer, voidTransfer };
    render(React.createElement(OrderTransfersPanel, { ...props, canRecord: true, canVoid: false }));
    expect(screen.queryByRole("button", { name: "Admin.OrderDesk.void" })).toBeNull();
    fireEvent.change(screen.getByLabelText(/Admin.OrderDesk.amount/), { target: { value: "15,50" } });
    fireEvent.click(screen.getByRole("button", { name: "Admin.OrderDesk.recordTransfer" }));
    await waitFor(() => expect(recordTransfer).toHaveBeenCalledWith(15.5, ""));

    cleanup();
    render(React.createElement(OrderTransfersPanel, { ...props, canRecord: true, canVoid: true }));
    fireEvent.click(screen.getByRole("button", { name: "Admin.OrderDesk.void" }));
    fireEvent.click(await screen.findByRole("button", { name: "Admin.OrderDesk.confirmVoid" }));
    expect(await screen.findByText("Admin.OrderDesk.err_void_reason_required")).toBeTruthy();
    expect(voidTransfer).not.toHaveBeenCalled();
    fireEvent.change(screen.getByLabelText(/Admin.OrderDesk.voidReason/), { target: { value: "Səhv yazılıb" } });
    fireEvent.click(screen.getByRole("button", { name: "Admin.OrderDesk.confirmVoid" }));
    await waitFor(() => expect(voidTransfer).toHaveBeenCalledWith("t1", "Səhv yazılıb"));
  });
});

describe("S9 marks, lines and seller access", () => {
  it("shows what is left to collect and the confirm-again mark", () => {
    render(React.createElement(OrderMarkBadges, {
      mark: {
        order_id: "o1", source: "whatsapp", unanswered_calls: 0, no_answer: false, paid_by_transfer: 20,
        to_collect: 33, overpaid: false, reconfirm: true, reconfirm_total: 53, short_units: 0,
      },
    }));
    expect(screen.getByText("Admin.OrderDesk.markWhatsapp")).toBeTruthy();
    expect(screen.getByText("Admin.OrderDesk.markReconfirm")).toBeTruthy();
    expect(screen.getByText("Admin.OrderDesk.markToCollect")).toBeTruthy();
  });

  it("adds a picked variant to its line and sums in qəpik", () => {
    const pick = { product_id: "p", variant_id: "v", title: "T", detail: "", price: 0.1 };
    let lines: DeskLine[] = addVariantLine([], pick);
    lines = addVariantLine(lines, pick);
    expect(lines).toHaveLength(1);
    expect(lines[0].quantity).toBe(2);
    expect(linesSubtotal([...lines, { key: "k", title: "U", detail: "", price: 0.2, quantity: 1 }])).toBe(0.4);
  });

  it("opens the orders screens to sellers", () => {
    // #541: the page gate replaced isStaffAllowedAdminPath; a seller (Seller keys) opens both.
    expect(canOpen(legacyAccess("staff"), "/admin/orders")).toBe(true);
    expect(canOpen(legacyAccess("staff"), "/admin/orders/new")).toBe(true);
    expect(MODULES.flatMap((m) => m.tabs).find((tab) => tab.href === "/admin/orders")).not.toHaveProperty("owner");
  });
});
