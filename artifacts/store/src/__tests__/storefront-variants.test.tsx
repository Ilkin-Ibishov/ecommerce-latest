// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import React from "react";
import { render, fireEvent, screen, cleanup } from "@testing-library/react";
import {
  extractStorefrontVariants,
  filterVariantImages,
  findMatchingVariant,
  formatVariantLabel,
  initialSelectedOptions,
  isBasePriceSelection,
  isOptionValueInStock,
} from "@/lib/storefront/variants";
import { VariantSelector } from "@/components/storefront/product-detail/VariantSelector";
import ProductGallery from "@/components/storefront/ProductGallery";

vi.mock("@/lib/i18n/context", () => ({
  useI18n: () => ({ t: (k: string) => (k === "ProductDetail.outOfStock" ? "Stokda yoxdur" : k), locale: "az" }),
}));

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
    expect(screen.getByRole("radio", { name: /100 sm/ }).className).toContain("line-through");

    fireEvent.click(screen.getByRole("radio", { name: "50 sm" }));
    expect(onSelect).toHaveBeenCalledWith("ot-size", "ov-50");
  });

  it("fails closed to 0 after loading when tracked availability is missing, and null when pending or untracked (H2)", () => {
    const product = {
      ...TEDDY,
      product_variants: [
        { id: "v-tracked", price: 25, is_default: true, sort_order: 0, track_stock: true, variant_option_values: [{ option_value_id: "ov-30" }] },
        { id: "v-service", price: 10, is_default: false, sort_order: 1, track_stock: false, variant_option_values: [{ option_value_id: "ov-50" }] },
      ],
    };
    const pending = extractStorefrontVariants(product, [], { availabilityPending: true });
    expect(pending.variants.find((v) => v.id === "v-tracked")?.available_quantity).toBeNull();
    expect(pending.variants.find((v) => v.id === "v-service")?.available_quantity).toBeNull();

    const loaded = extractStorefrontVariants(product, [], { availabilityPending: false });
    expect(loaded.variants.find((v) => v.id === "v-tracked")?.available_quantity).toBe(0);
    expect(loaded.variants.find((v) => v.id === "v-service")?.available_quantity).toBeNull();
  });

  it("tie-breaks option labels deterministically by option type name when sort_order collides (M8)", () => {
    const product = {
      id: "p-tie",
      price: 30,
      product_option_types: [
        { id: "ot-size", name: "Ölçü", sort_order: 0, product_option_values: [{ id: "ov-50", value: "50 sm", sort_order: 0 }] },
        { id: "ot-color", name: "Rəng", sort_order: 0, product_option_values: [{ id: "ov-brown", value: "Qəhvəyi", sort_order: 0 }] },
      ],
      product_variants: [
        {
          id: "v-1",
          price: 30,
          is_default: true,
          sort_order: 0,
          track_stock: true,
          variant_option_values: [{ option_value_id: "ov-50" }, { option_value_id: "ov-brown" }],
        },
      ],
    };
    const { variants } = extractStorefrontVariants(product, [{ variant_id: "v-1", available_quantity: 2 }]);
    const expected = ["Ölçü", "Rəng"].sort((a, b) => a.localeCompare(b))[0] === "Ölçü"
      ? "50 sm · Qəhvəyi"
      : "Qəhvəyi · 50 sm";
    expect(formatVariantLabel(variants[0])).toBe(expected);
  });

  it("supports roving tabindex, arrow-key navigation, and sr-only out-of-stock label (M4)", () => {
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

    const r30 = screen.getByRole("radio", { name: "30 sm" });
    const r50 = screen.getByRole("radio", { name: "50 sm" });
    const r100 = screen.getByRole("radio", { name: /100 sm/ });

    expect(r30.getAttribute("tabindex")).toBe("0");
    expect(r50.getAttribute("tabindex")).toBe("-1");
    expect(r100.textContent).toContain("Stokda yoxdur");

    fireEvent.keyDown(r30, { key: "ArrowRight" });
    expect(onSelect).toHaveBeenLastCalledWith("ot-size", "ov-50");

    fireEvent.keyDown(r30, { key: "ArrowLeft" });
    expect(onSelect).toHaveBeenLastCalledWith("ot-size", "ov-100");
  });

  it("filters out archived variants and orders dedicated variant images before shared ones (Phase 4)", () => {
    const product = {
      ...TEDDY,
      product_variants: [
        ...TEDDY.product_variants,
        { id: "v-old", sku: "OLD", price: 15, is_default: false, sort_order: 3, track_stock: true, archived_at: "2026-12-27T00:00:00Z", variant_option_values: [] },
      ],
    };
    const { variants } = extractStorefrontVariants(product, []);
    expect(variants.map((v) => v.id)).not.toContain("v-old");

    const images = [
      { id: "shared-1", url: "https://example.test/s1.jpg", sort_order: 0, variant_id: null },
      { id: "v50-1", url: "https://example.test/v50.jpg", sort_order: 1, variant_id: "v-50" },
      { id: "v30-1", url: "https://example.test/v30.jpg", sort_order: 2, variant_id: "v-30" },
    ];
    expect(filterVariantImages(images, "v-50").map((i) => i.id)).toEqual(["v50-1", "shared-1"]);
    expect(filterVariantImages(images, "v-100").map((i) => i.id)).toEqual(["shared-1"]);
    expect(filterVariantImages(images, null).map((i) => i.id)).toEqual(["shared-1", "v50-1", "v30-1"]);
  });

  it("ignores option types with no values or no active variant usage, so the variant still matches", () => {
    const product = {
      ...TEDDY,
      product_option_types: [
        ...TEDDY.product_option_types,
        { id: "ot-empty", name: "Rəng", sort_order: 1, product_option_values: [] },
        { id: "ot-unused", name: "Material", sort_order: 2, product_option_values: [{ id: "ov-cotton", value: "Pambıq", sort_order: 0 }] },
      ],
    };
    const { optionTypes, variants } = extractStorefrontVariants(product, [{ variant_id: "v-30", available_quantity: 2 }]);
    expect(optionTypes.map((ot) => ot.id)).toEqual(["ot-size"]);

    const matched = findMatchingVariant(variants, optionTypes, { "ot-size": "ov-30" });
    expect(matched?.id).toBe("v-30");
  });

  it("#765: offers two option-less active variants by SKU, so the dearer one can be chosen", () => {
    const product = {
      id: "p-box", price: 60, product_option_types: [],
      product_variants: [
        { id: "v-xl", sku: "GG-BOX-001-XL", price: "115.00", is_default: false, sort_order: 0, variant_option_values: [] },
        { id: "v-std", sku: "GG-BOX-001", price: "60.00", is_default: true, sort_order: 0, variant_option_values: [] },
        { id: "v-old", sku: "GG-BOX-OLD", price: "50.00", archived_at: "2026-12-01", variant_option_values: [] },
      ],
    };
    const { optionTypes, variants } = extractStorefrontVariants(product, [
      { variant_id: "v-xl", available_quantity: 3 }, { variant_id: "v-std", available_quantity: 5 }]);
    expect(optionTypes).toHaveLength(1);
    expect(optionTypes[0].values.map((v) => v.value)).toEqual(["GG-BOX-001", "GG-BOX-001-XL"]);
    const xl = findMatchingVariant(variants, optionTypes, { [optionTypes[0].id]: "v-xl" });
    expect(xl).toMatchObject({ id: "v-xl", price: 115 });
    expect(formatVariantLabel(xl)).toBe("GG-BOX-001-XL");
    // One variant without options stays a plain product with no choice.
    const single = extractStorefrontVariants({ ...product, product_variants: [product.product_variants[1]] }, []);
    expect(single.optionTypes).toEqual([]);
  });

  it("only the product's own price qualifies for a sale/discount (no fake discount on a cheaper variant)", () => {
    const { variants } = extractStorefrontVariants(TEDDY, [{ variant_id: "v-30", available_quantity: 2 }]);
    const cheaper = variants.find((v) => v.id === "v-30")!;
    // TEDDY: product price 25, v-30 = 25 (base), v-50 = 40 (not base)
    const priced40 = variants.find((v) => v.id === "v-50")!;
    expect(isBasePriceSelection(null, TEDDY.price)).toBe(true);
    expect(isBasePriceSelection(cheaper, TEDDY.price)).toBe(true);
    expect(isBasePriceSelection(priced40, TEDDY.price)).toBe(false);
  });

  it("preserves caller-supplied variant image order in ProductGallery (C1)", () => {
    const ordered = [
      { id: "v50", url: "https://example.test/v50.jpg", sort_order: 2 },
      { id: "shared", url: "https://example.test/shared.jpg", sort_order: 0 },
    ];
    const { container } = render(React.createElement(ProductGallery, { images: ordered, title: "Teddy" }));
    const imgs = Array.from(container.querySelectorAll("button[aria-label*='openImage'] img"));
    expect(imgs[0]?.getAttribute("src")).toContain("v50.jpg");
    expect(imgs[1]?.getAttribute("src")).toContain("shared.jpg");
  });
});
