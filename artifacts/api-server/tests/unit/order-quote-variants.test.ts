import { describe, it, expect, vi } from "vitest";
import { quoteOrder } from "../../src/services/order-quote";

function makeDb(opts: {
  products: unknown[];
  avail?: Array<{ variant_id: string; available_quantity: number | null }>;
  deliveryFee?: number | null;
}) {
  return {
    from: (table: string) => {
      if (table === "products") {
        return { select: () => ({ in: async () => ({ data: opts.products }) }) };
      }
      if (table === "product_variant_availability") {
        return { select: () => ({ in: async () => ({ data: opts.avail ?? [] }) }) };
      }
      if (table === "delivery_methods" || table === "delivery_zones") {
        return { select: () => ({ eq: () => ({ order: async () => ({ data: [] }) }), order: async () => ({ data: [] }) }) };
      }
      if (table === "site_settings") {
        return {
          select: () => ({
            maybeSingle: async () => ({ data: { delivery_fee_azn: opts.deliveryFee ?? null, free_delivery_threshold_azn: null } }),
          }),
        };
      }
      return { select: () => ({ maybeSingle: async () => ({ data: null }) }) };
    },
  };
}

const TEDDY_PRODUCT = {
  id: "p-teddy",
  price: 25,
  stock: 10,
  kind: "single",
  status: "active",
  product_translations: [{ lang_code: "az", title: "Teddy Bear" }],
  product_variants: [
    {
      id: "v-30", price: 25, on_hand: 4, sku: "TB-30", is_default: true,
      variant_option_values: [{ product_option_values: { value: "30 sm", product_option_types: { sort_order: 0 } } }],
    },
    {
      id: "v-50", price: 40, on_hand: 3, sku: "TB-50", is_default: false,
      variant_option_values: [{ product_option_values: { value: "50 sm", product_option_types: { sort_order: 0 } } }],
    },
  ],
};

describe("quoteOrder variant handling (#754 Phase 3)", () => {
  vi.mock("../../src/services/delivery-methods", () => ({
    loadDeliveryMethods: async () => [],
    chooseDelivery: () => ({ kind: "legacy" }),
  }));

  it("prices the explicitly chosen variant and snapshots its option label", async () => {
    const db = makeDb({
      products: [TEDDY_PRODUCT],
      avail: [{ variant_id: "v-30", available_quantity: 4 }, { variant_id: "v-50", available_quantity: 3 }],
    });
    const res = await quoteOrder(db as never, {
      items: [{ product_id: "p-teddy", variant_id: "v-50", quantity: 2 }],
      displayedTotal: 80,
    });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.quote.subtotal).toBe(80);
    expect(res.quote.items[0]).toMatchObject({
      variant_id: "v-50",
      product_price_snapshot: 40,
      sku_snapshot: "TB-50",
      variant_title_snapshot: "Teddy Bear (50 sm)",
    });
  });

  it("refuses unknown variant_id (400) instead of falling back to default variant", async () => {
    const db = makeDb({ products: [TEDDY_PRODUCT] });
    const res = await quoteOrder(db as never, {
      items: [{ product_id: "p-teddy", variant_id: "v-deleted", quantity: 1 }],
      displayedTotal: 25,
    });
    expect(res).toMatchObject({ ok: false, status: 400, body: { error: "Variant not found", variant_id: "v-deleted" } });
  });

  it("returns variant_prices on 409 total_changed", async () => {
    const db = makeDb({
      products: [TEDDY_PRODUCT],
      avail: [{ variant_id: "v-50", available_quantity: 3 }],
    });
    const res = await quoteOrder(db as never, {
      items: [{ product_id: "p-teddy", variant_id: "v-50", quantity: 1 }],
      displayedTotal: 25,
    });
    expect(res).toMatchObject({
      ok: false,
      status: 409,
      body: { error: "total_changed", variant_prices: { "v-30": 25, "v-50": 40 } },
    });
  });
});
