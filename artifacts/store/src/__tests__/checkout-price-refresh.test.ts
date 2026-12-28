// @vitest-environment jsdom
// #785: a line the price refresh drops (archived variant) is reported to the shopper.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { renderHook, waitFor, cleanup } from "@testing-library/react";

const m = vi.hoisted(() => ({
  cart: {
    items: [{ product_id: "p1", variant_id: "v1", price: 10, quantity: 1 }],
    removeItem: vi.fn(), setPrice: vi.fn(), updateQty: vi.fn(),
  },
  apiFetch: vi.fn(),
}));
vi.mock("@/lib/cart/context", () => ({ useCart: () => m.cart }));
vi.mock("@/lib/api-client", () => ({ apiFetch: m.apiFetch }));

import { useCartPriceRefresh } from "@/components/storefront/checkout/useCartPriceRefresh";

const answer = (variants: Record<string, unknown>) =>
  m.apiFetch.mockResolvedValue({ ok: true, json: async () => ({ p1: { price: 12, available: 5, variants } }) });

beforeEach(() => vi.clearAllMocks());
afterEach(() => cleanup());

describe("useCartPriceRefresh", () => {
  it("removes an archived variant's line and says so once", async () => {
    answer({});
    const onRemoved = vi.fn();
    renderHook(() => useCartPriceRefresh(onRemoved));
    await waitFor(() => expect(onRemoved).toHaveBeenCalledTimes(1));
    expect(m.cart.removeItem).toHaveBeenCalledTimes(1);
  });

  it("says nothing when every line stays", async () => {
    answer({ v1: { price: 12, available: 5 } });
    const onRemoved = vi.fn();
    renderHook(() => useCartPriceRefresh(onRemoved));
    await waitFor(() => expect(m.cart.setPrice).toHaveBeenCalled());
    expect(m.cart.removeItem).not.toHaveBeenCalled();
    expect(onRemoved).not.toHaveBeenCalled();
  });
});
