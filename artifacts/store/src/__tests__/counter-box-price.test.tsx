// @vitest-environment jsdom
// #781 (§11): a seller never sells a gift box below its own price (the database refuses it, ST137); the owner
// (discounts.override) may, and anyone may sell above it.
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

function renderBox(onPrice = vi.fn(), overridesLimits = false) {
  render(React.createElement(CartLines, {
    lines: [box], nets: [101], discounts: [0], locked: false, overridesLimits,
    onQuantity: vi.fn(), onPrice, onDiscount: vi.fn(), onRemove: vi.fn(), onCounted: vi.fn(),
  }));
  return { onPrice, input: screen.getByLabelText("Admin.Counter.unitPrice") as HTMLInputElement };
}

describe("gift box price at the till", () => {
  it("refuses a seller's price below the box price and says why", () => {
    const { onPrice, input } = renderBox();
    fireEvent.change(input, { target: { value: "90" } });
    fireEvent.blur(input);
    expect(onPrice).not.toHaveBeenCalled();
    expect(input.value).toBe("101.00");
    expect(screen.getByText("Admin.Counter.boxBelowPrice")).toBeTruthy();
  });

  it("lets the owner cut a box, as the S13 spec allows", () => {
    const { onPrice, input } = renderBox(vi.fn(), true);
    fireEvent.change(input, { target: { value: "90" } });
    fireEvent.blur(input);
    expect(onPrice).toHaveBeenCalledWith("b", 90);
  });

  it("takes a price above the box price", () => {
    const { onPrice, input } = renderBox();
    fireEvent.change(input, { target: { value: "110" } });
    fireEvent.blur(input);
    expect(onPrice).toHaveBeenCalledWith("b", 110);
  });
});
