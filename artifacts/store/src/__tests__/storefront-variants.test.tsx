// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import React from "react";
import { render, fireEvent, screen, cleanup } from "@testing-library/react";
import {
  extractStorefrontVariants,
  findMatchingVariant,
  formatVariantLabel,
  initialSelectedOptions,
  isOptionValueInStock,
} from "@/lib/storefront/variants";
import { VariantSelector } from "@/components/storefront/product-detail/VariantSelector";

afterEach(() => cleanup());

const TEDDY = {
  id: "p-teddy",
  price: 25,
  product_option_types: [
    {
      id: "ot-size",
      name: "Ölçü",
      sort_order: 0,
      product_option_values: [
        { id: "ov-30", value: "30 sm", sort_order: 0 },
        { id: "ov-50", value: "50 sm", sort_order: 1 },
        { id: "ov-100", value: "100 sm", sort_order: 2 },
      ],
    },
  ],
  product_variants: [
    { id: "v-30", sku: "TB-30", price: 25, is_default: true, sort_order: 0, track_stock: true, variant_option_values: [{ option_value_id: "ov-30" }] },
    { id: "v-50", sku: "TB-50", price: 40, is_default: false, sort_order: 1, track_stock: true, variant_option_values: [{ option_value_id: "ov-50" }] },
    { id: "v-100", sku: "TB-100", price: 85, is_default: false, sort_order: 2, track_stock: true, variant_option_values: [{ option_value_id: "ov-100" }] },
  ],
};

describe("storefront variants (#754 Phase 3)", () => {
  it("extracts options and per-variant availability, defaulting to first in-stock variant or preferred URL variant", () => {
    const { optionTypes, variants } = extractStorefrontVariants(TEDDY, [
      { variant_id: "v-30", available_quantity: 0 },
      { variant_id: "v-50", available_quantity: 3 },
      { variant_id: "v-100", available_quantity: 0 },
    ]);
    expect(optionTypes).toHaveLength(1);
    expect(variants).toHaveLength(3);

    // Default v-30 is out of stock -> auto-picks v-50
    const initial = initialSelectedOptions(variants, optionTypes);
    expect(initial).toEqual({ "ot-size": "ov-50" });
    const matched = findMatchingVariant(variants, optionTypes, initial);
    expect(matched?.id).toBe("v-50");
    expect(formatVariantLabel(matched)).toBe("50 sm");

    // URL preference overrides auto-pick
    expect(initialSelectedOptions(variants, optionTypes, "v-100")).toEqual({ "ot-size": "ov-100" });

    // Stock state per chip
    expect(isOptionValueInStock(variants, optionTypes, initial, "ot-size", "ov-50")).toBe(true);
    expect(isOptionValueInStock(variants, optionTypes, initial, "ot-size", "ov-100")).toBe(false);
  });

  it("renders accessible radiogroup chips and fires onSelect", () => {
    const { optionTypes, variants } = extractStorefrontVariants(TEDDY, [
      { variant_id: "v-30", available_quantity: 2 },
      { variant_id: "v-50", available_quantity: 3 },
      { variant_id: "v-100", available_quantity: 0 },
    ]);
    const onSelect = vi.fn();
    render(React.createElement(VariantSelector, {
      optionTypes,
      variants,
      selected: { "ot-size": "ov-30" },
      onSelect,
    }));

    expect(screen.getByRole("radiogroup", { name: "Ölçü" })).toBeTruthy();
    expect(screen.getByRole("radio", { name: "30 sm" }).getAttribute("aria-checked")).toBe("true");
    expect(screen.getByRole("radio", { name: "100 sm" }).className).toContain("line-through");

    fireEvent.click(screen.getByRole("radio", { name: "50 sm" }));
    expect(onSelect).toHaveBeenCalledWith("ot-size", "ov-50");
  });
});
