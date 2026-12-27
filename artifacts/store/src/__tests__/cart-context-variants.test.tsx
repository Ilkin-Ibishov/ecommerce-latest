// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import React from "react";
import { renderHook, act, cleanup } from "@testing-library/react";

vi.mock("@/lib/posthog", () => ({
  captureEvent: vi.fn(),
}));

import { CartProvider, useCart, cartItemKey } from "@/lib/cart/context";

const wrapper = ({ children }: { children: React.ReactNode }) => (
  <CartProvider>{children}</CartProvider>
);

const ITEM_30 = {
  product_id: "teddy",
  variant_id: "v-30",
  variant_label: "30 sm",
  slug: "teddy",
  title: "Teddy Bear",
  price: 25,
  image: null,
};

const ITEM_50 = {
  product_id: "teddy",
  variant_id: "v-50",
  variant_label: "50 sm",
  slug: "teddy",
  title: "Teddy Bear",
  price: 40,
  image: null,
};

beforeEach(() => localStorage.clear());
afterEach(() => cleanup());

describe("CartProvider variant operations (#754 Phase 3)", () => {
  it("keeps distinct variants separate and merges matching product+variant on ADD", () => {
    const { result } = renderHook(() => useCart(), { wrapper });

    act(() => {
      expect(result.current.addItem(ITEM_30, 1)).toBe(true);
      expect(result.current.addItem(ITEM_50, 2)).toBe(true);
      expect(result.current.addItem(ITEM_30, 3)).toBe(true);
    });

    expect(result.current.items).toHaveLength(2);
    expect(result.current.getItemQty(cartItemKey(ITEM_30))).toBe(4);
    expect(result.current.getItemQty(cartItemKey(ITEM_50))).toBe(2);
    expect(result.current.itemCount).toBe(6);
    expect(result.current.subtotal).toBe(4 * 25 + 2 * 40);
  });

  it("updates qty, updates price, and removes only the targeted variant key", () => {
    const { result } = renderHook(() => useCart(), { wrapper });
    const k30 = cartItemKey(ITEM_30);
    const k50 = cartItemKey(ITEM_50);

    act(() => {
      result.current.addItem(ITEM_30, 1);
      result.current.addItem(ITEM_50, 1);
    });

    act(() => {
      result.current.updateQty(k30, 3);
      result.current.setPrice(k50, 45);
    });
    expect(result.current.getItemQty(k30)).toBe(3);
    expect(result.current.items.find((i) => cartItemKey(i) === k50)?.price).toBe(45);

    act(() => {
      result.current.removeItem(k30);
    });
    expect(result.current.items).toHaveLength(1);
    expect(cartItemKey(result.current.items[0])).toBe(k50);

    // Price <= 0 removes the targeted variant line
    act(() => {
      result.current.setPrice(k50, 0);
    });
    expect(result.current.items).toHaveLength(0);
  });

  it("keeps variant lines untouched when removing a legacy variant-less product_id (M3)", () => {
    const { result } = renderHook(() => useCart(), { wrapper });
    const LEGACY = { product_id: "teddy", slug: "teddy", title: "Teddy Bear", price: 20, image: null };

    act(() => {
      result.current.addItem(LEGACY, 1);
      result.current.addItem(ITEM_30, 1);
      result.current.addItem(ITEM_50, 1);
    });
    act(() => {
      result.current.removeItem("teddy");
    });
    expect(result.current.items.map(cartItemKey)).toEqual([cartItemKey(ITEM_30), cartItemKey(ITEM_50)]);
  });
});
