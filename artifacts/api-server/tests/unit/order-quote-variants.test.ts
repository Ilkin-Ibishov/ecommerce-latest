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
      variant_title_snapshot: "50 sm",
    });
  });

  it("checks availability query errors and allows untracked service variants without avail rows (H3)", async () => {
    const errDb = {
      from: (table: string) => {
        if (table === "products") return { select: () => ({ in: async () => ({ data: [TEDDY_PRODUCT], error: null }) }) };
        if (table === "product_variant_availability") return { select: () => ({ in: async () => ({ data: null, error: { message: "boom" } }) }) };
        return { select: () => ({ maybeSingle: async () => ({ data: null }) }) };
      },
    };
    expect(await quoteOrder(errDb as never, {
      items: [{ product_id: "p-teddy", variant_id: "v-30", quantity: 1 }],
      displayedTotal: 25,
    })).toMatchObject({ ok: false, status: 500 });

    const serviceProduct = {
      ...TEDDY_PRODUCT,
      product_variants: [{ id: "v-svc", price: 10, on_hand: 0, sku: "WRAP", is_default: true, track_stock: false, variant_option_values: [] }],
    };
    const svcDb = makeDb({ products: [serviceProduct], avail: [] });
    const ok = await quoteOrder(svcDb as never, {
      items: [{ product_id: "p-teddy", variant_id: "v-svc", quantity: 5 }],
      displayedTotal: 50,
    });
    expect(ok.ok).toBe(true);
  });

  it("accumulates duplicate variant lines when checking stock (H3)", async () => {
    const db = makeDb({
      products: [TEDDY_PRODUCT],
      avail: [{ variant_id: "v-30", available_quantity: 3 }],
    });
    const res = await quoteOrder(db as never, {
      items: [
        { product_id: "p-teddy", variant_id: "v-30", quantity: 2 },
        { product_id: "p-teddy", quantity: 2 }, // legacy resolves to default v-30 -> total 4 > 3
      ],
      displayedTotal: 100,
    });
    expect(res).toMatchObject({ ok: false, status: 400, body: { error: "Insufficient stock" } });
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

  it("tie-breaks variant option labels deterministically by option type name when sort_order collides (M8)", async () => {
    const product = {
      ...TEDDY_PRODUCT,
      product_variants: [{
        id: "v-combo",
        price: 50,
        on_hand: 3,
        sku: "TB-C",
        is_default: true,
        variant_option_values: [
          { product_option_values: { value: "50 sm", product_option_types: { name: "Ölçü", sort_order: 0 } } },
          { product_option_values: { value: "Qəhvəyi", product_option_types: { name: "Rəng", sort_order: 0 } } },
        ],
      }],
    };
    const db = makeDb({ products: [product], avail: [{ variant_id: "v-combo", available_quantity: 3 }] });
    const res = await quoteOrder(db as never, {
      items: [{ product_id: "p-teddy", variant_id: "v-combo", quantity: 1 }],
      displayedTotal: 50,
    });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    const expected = ["Ölçü", "Rəng"].sort((a, b) => a.localeCompare(b))[0] === "Ölçü"
      ? "50 sm · Qəhvəyi"
      : "Qəhvəyi · 50 sm";
    expect(res.quote.items[0].variant_title_snapshot).toBe(expected);
  });

  it("refuses an archived variant explicitly chosen in quoteOrder (Phase 4)", async () => {
    const product = {
      ...TEDDY_PRODUCT,
      product_variants: [
        { id: "v-30", price: 25, on_hand: 4, sku: "TB-30", is_default: true, archived_at: null, variant_option_values: [] },
        { id: "v-old", price: 30, on_hand: 2, sku: "TB-OLD", is_default: false, archived_at: "2026-12-27T00:00:00Z", variant_option_values: [] },
      ],
    };
    const db = makeDb({ products: [product], avail: [{ variant_id: "v-30", available_quantity: 4 }] });
    const res = await quoteOrder(db as never, {
      items: [{ product_id: "p-teddy", variant_id: "v-old", quantity: 1 }],
      displayedTotal: 30,
    });
    expect(res).toMatchObject({ ok: false, status: 409, body: { error: "variant_archived", variant_id: "v-old" } });
  });

  it("refuses product when all variants are archived and excludes archived variants from total_changed (H4)", async () => {
    const allArchived = {
      ...TEDDY_PRODUCT,
      product_variants: [
        { id: "v-old", price: 30, on_hand: 5, sku: "OLD", is_default: true, archived_at: "2026-12-27T00:00:00Z", variant_option_values: [] },
      ],
    };
    const db1 = makeDb({ products: [allArchived], avail: [] });
    expect(await quoteOrder(db1 as never, {
      items: [{ product_id: "p-teddy", quantity: 1 }],
      displayedTotal: 30,
    })).toMatchObject({ ok: false, status: 409, body: { error: "variant_archived" } });

    const mixed = {
      ...TEDDY_PRODUCT,
      product_variants: [
        { id: "v-active", price: 40, on_hand: 5, sku: "ACT", is_default: true, archived_at: null, variant_option_values: [] },
        { id: "v-arch", price: 99, on_hand: 5, sku: "OLD", is_default: false, archived_at: "2026-12-27T00:00:00Z", variant_option_values: [] },
      ],
    };
    const db2 = makeDb({ products: [mixed], avail: [{ variant_id: "v-active", available_quantity: 5 }] });
    const changed = await quoteOrder(db2 as never, {
      items: [{ product_id: "p-teddy", variant_id: "v-active", quantity: 1 }],
      displayedTotal: 25,
    });
    expect(changed).toMatchObject({
      ok: false,
      status: 409,
      body: { error: "total_changed", variant_prices: { "v-active": 40 } },
    });
  });
});
