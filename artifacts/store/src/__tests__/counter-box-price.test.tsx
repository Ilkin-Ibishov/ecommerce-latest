// @vitest-environment jsdom
// #781 (§11): the till never sells a gift box below its own price; above it, and any price on other lines, is allowed.
import { describe, it, expect, vi, afterEach } from "vitest";
import React from "react";
import { render, fireEvent, screen, cleanup } from "@testing-library/react";
import { CartLines } from "@/components/admin/counter/CartLines";
import type { CartLine } from "@/components/admin/counter/types";

afterEach(cleanup);

const box: CartLine = {
  key: "b", variant_id: "vb", title: "Suprise qutu", options: "", quantity: 1, unit_price: 101, list_price: 101,
  on_hand: 5, available: 5, reserved_quantity: 0, reservations: [], box_parts: [],
};

function renderBox(onPrice = vi.fn()) {
  render(React.createElement(CartLines, {
    lines: [box], nets: [101], discounts: [0], locked: false,
    onQuantity: vi.fn(), onPrice, onDiscount: vi.fn(), onRemove: vi.fn(), onCounted: vi.fn(),
  }));
  return { onPrice, input: screen.getByLabelText("Admin.Counter.unitPrice") as HTMLInputElement };
}

describe("gift box price at the till", () => {
  it("refuses a price below the box price and says why", () => {
    const { onPrice, input } = renderBox();
    fireEvent.change(input, { target: { value: "90" } });
    fireEvent.blur(input);
    expect(onPrice).not.toHaveBeenCalled();
    expect(input.value).toBe("101.00");
    expect(screen.getByText("Admin.Counter.boxBelowPrice")).toBeTruthy();
  });

  it("takes a price above the box price", () => {
    const { onPrice, input } = renderBox();
    fireEvent.change(input, { target: { value: "110" } });
    fireEvent.blur(input);
    expect(onPrice).toHaveBeenCalledWith("b", 110);
  });
});
