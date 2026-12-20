// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import React from "react";
import { render, fireEvent, waitFor, screen, cleanup } from "@testing-library/react";
import { OrderEditPanel } from "@/pages/admin/order-detail/OrderEditPanel";
import { jsonResponse } from "@/__tests__/helpers/http";

// #499 (BR-20): while an order is packed the owner changes only its items, with a reason, what happened to the item and the
// customer's yes; the save sends them as packing.
const mocks = vi.hoisted(() => ({ adminFetchSpy: vi.fn() }));
vi.mock("@/lib/admin-fetch", () => ({ adminFetch: mocks.adminFetchSpy }));
vi.mock("@/lib/api", () => ({ apiUrl: (p: string) => `/api${p}` }));
vi.mock("@/lib/i18n/context");
vi.mock("@/lib/delivery", () => ({ useDeliveryOptions: () => ({ methods: [], loading: false, error: null }) }));
vi.mock("@/components/delivery/DeliveryPicker", () => ({ DeliveryPicker: () => <div>delivery-picker</div> }));
vi.mock("@/components/admin/order-desk/VariantSearch", () => ({ VariantSearch: () => null }));
vi.mock("@/components/admin/order-desk/OrderLinesEditor", () => ({
  OrderLinesEditor: ({ lines, onChange }: { lines: Array<{ quantity: number }>; onChange: (l: unknown[]) => void }) => (
    <button type="button" onClick={() => onChange(lines.map((l) => ({ ...l, quantity: l.quantity - 1 })))}>one less</button>
  ),
  linesSubtotal: () => 0,
  addVariantLine: (l: unknown[]) => l,
  lineFromLookup: (x: unknown) => x,
}));

const order = (status: string) => ({
  id: "o1", status, customer_name: "Aysel", customer_phone: "+994501112233", delivery_address: "Baku", notes: null,
  city: "Bakı", delivery_method_id: "m1",
  order_items: [{ id: "i1", product_title_snapshot: "Cup", variant_title_snapshot: null, sku_snapshot: null,
    product_price_snapshot: 8, quantity: 2, variant_id: "v1" }],
});

beforeEach(() => vi.clearAllMocks());
afterEach(() => cleanup());

describe("#499 change at packing", () => {
  it("shows only the items and the packing fields on a ready order", () => {
    render(<OrderEditPanel order={order("ready_for_dispatch")} isOwner onSaved={() => {}} />);
    expect(screen.getByText("Admin.OrderDesk.packingTitle")).toBeTruthy();
    expect(screen.queryByText("Admin.OrderDesk.customerName")).toBeNull();
    expect(screen.queryByText("delivery-picker")).toBeNull();
    expect(screen.getByText("Admin.OrderDesk.packingAgreed")).toBeTruthy();
  });

  it("shows a seller no change at packing: it writes stock off, so it is the owner's", () => {
    const { container } = render(<OrderEditPanel order={order("preparing")} isOwner={false} onSaved={() => {}} />);
    expect(container.innerHTML).toBe("");
  });

  it("keeps the plain edit before packing and shows nothing once the order left", () => {
    render(<OrderEditPanel order={order("phone_verified")} isOwner={false} onSaved={() => {}} />);
    expect(screen.getByText("Admin.OrderDesk.customerName")).toBeTruthy();
    expect(screen.queryByText("Admin.OrderDesk.packingAgreed")).toBeNull();
    cleanup();
    const { container } = render(<OrderEditPanel order={order("shipped")} isOwner onSaved={() => {}} />);
    expect(container.innerHTML).toBe("");
  });

  it("saves with the reason, the stock reason and the customer's yes", async () => {
    mocks.adminFetchSpy
      .mockResolvedValueOnce(jsonResponse({ old_total: 21, new_total: 13, subtotal: 8, discount: 0, delivery_fee: 5, reconfirm: false, preview: true }))
      .mockResolvedValueOnce(jsonResponse({ old_total: 21, new_total: 13, subtotal: 8, discount: 0, delivery_fee: 5, reconfirm: false, preview: false }));
    const onSaved = vi.fn();
    render(<OrderEditPanel order={order("preparing")} isOwner onSaved={onSaved} />);
    fireEvent.click(screen.getByText("one less"));
    fireEvent.click(screen.getByText("Admin.OrderDesk.checkTotal"));
    await waitFor(() => expect(screen.getByText("Admin.OrderDesk.newTotal")).toBeTruthy());
    const save = screen.getByText("Admin.OrderDesk.saveChanges").closest("button")!;
    expect(save.disabled).toBe(true);
    fireEvent.change(screen.getByRole("textbox"), { target: { value: " Cup broken " } });
    fireEvent.click(screen.getByLabelText("Admin.OrderDesk.packingAgreed"));
    expect(save.disabled).toBe(true);
    fireEvent.click(screen.getByLabelText("Admin.OrderDesk.stockDamaged"));
    expect(save.disabled).toBe(false);
    fireEvent.click(save);
    await waitFor(() => expect(onSaved).toHaveBeenCalled());
    const body = JSON.parse(mocks.adminFetchSpy.mock.calls[1]![1].body as string);
    expect(body).toEqual({ items: [{ item_id: "i1", quantity: 1 }], displayed_total: 13,
      packing: { reason: "Cup broken", stock_reason: "damaged", customer_agreed: true } });
  });
});
