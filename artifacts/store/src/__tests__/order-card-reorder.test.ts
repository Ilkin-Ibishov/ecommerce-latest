// @vitest-environment jsdom
// #785: "order again" says when it left out a variant that is no longer sold.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import React from "react";
import { render, fireEvent, screen, waitFor, cleanup } from "@testing-library/react";

const m = vi.hoisted(() => ({ addItem: vi.fn(() => true), apiFetch: vi.fn(), toast: vi.fn() }));
vi.mock("@/lib/i18n/context");
vi.mock("@/lib/cart/context", () => ({ useCart: () => ({ addItem: m.addItem }) }));
vi.mock("@/lib/api-client", () => ({ apiFetch: m.apiFetch }));
vi.mock("@/hooks/use-toast", () => ({ toast: m.toast }));

import { OrderCard } from "@/components/storefront/profile/OrderCard";

const line = (id: string, variant_id: string) => ({
  id, product_id: "p1", variant_id, quantity: 1, product_title_snapshot: "Vase", line_total: 10,
});
const order = {
  id: "11111111-1111-4111-8111-111111111111", order_number: 7, status: "delivered",
  created_at: "2026-12-01T10:00:00Z", total_azn: 20, order_items: [line("l1", "v-live"), line("l2", "v-archived")],
};
const priced = (variants: Record<string, unknown>) =>
  m.apiFetch.mockResolvedValue({ ok: true, json: async () => ({ p1: { slug: "vase", price: 10, variants } }) });
const reorder = () => {
  render(React.createElement(OrderCard, { order, locale: "az" }));
  fireEvent.click(screen.getByText("Profile.reorderAll"));
};

beforeEach(() => vi.clearAllMocks());
afterEach(() => cleanup());

describe("OrderCard reorder", () => {
  it("adds the live variant and tells the shopper one was left out", async () => {
    priced({ "v-live": { price: 10 } });
    reorder();
    await waitFor(() => expect(m.toast).toHaveBeenCalledWith({ description: "Toast.cartItemsRemoved", variant: "destructive" }));
    expect(m.addItem).toHaveBeenCalledTimes(1);
  });

  it("shows no toast when every line is added", async () => {
    priced({ "v-live": { price: 10 }, "v-archived": { price: 10 } });
    reorder();
    await waitFor(() => expect(m.addItem).toHaveBeenCalledTimes(2));
    expect(m.toast).not.toHaveBeenCalled();
  });
});
