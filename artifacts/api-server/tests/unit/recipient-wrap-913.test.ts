import { describe, it, expect, vi } from "vitest";
import { quoteOrder } from "../../src/services/order-quote";
import { loadRecipientWrap, wrapOrderItem } from "../../src/services/recipient-wrap";

// #913: the packaging of a gift order, one variant of the product named in store_settings recipient_wrap_product_id.

vi.mock("../../src/services/delivery-methods", () => ({
  loadDeliveryMethods: async () => [],
  chooseDelivery: () => ({ kind: "legacy" }),
}));

const WRAP = {
  id: "p-wrap", price: 0, stock: 0, kind: "single", status: "hidden",
  product_translations: [{ lang_code: "az", title: "Qablaşdırma" }],
  product_variants: [
    { id: "v-box", price: 12, archived_at: null, track_stock: false, is_default: false,
      variant_option_values: [{ product_option_values: { value: "Premium qutu", product_option_types: { name: "Növ", sort_order: 0 } } }] },
    { id: "v-std", price: 0, archived_at: null, track_stock: false, is_default: true,
      variant_option_values: [{ product_option_values: { value: "Standart", product_option_types: { name: "Növ", sort_order: 0 } } }] },
    { id: "v-old", price: 3, archived_at: "2026-12-30T10:00:00Z", track_stock: false, is_default: false,
      variant_option_values: [{ product_option_values: { value: "Köhnə", product_option_types: { name: "Növ", sort_order: 0 } } }] },
  ],
};
const VASE = {
  id: "p-vase", price: 50, stock: 5, kind: "single", status: "active",
  product_translations: [{ lang_code: "az", title: "Vaza" }],
  product_variants: [{ id: "v-vase", price: 50, archived_at: null, track_stock: false, is_default: true }],
};

function wrapDb(setting: string | null, product: unknown) {
  return {
    from: (table: string) => ({
      select: () => ({
        eq: () => ({
          maybeSingle: async () => ({ data: table === "store_settings" ? (setting === null ? null : { value: setting }) : product }),
        }),
      }),
    }),
  };
}

describe("loadRecipientWrap", () => {
  it("lists the active variants, cheapest first, with their option labels", async () => {
    const wrap = await loadRecipientWrap(wrapDb("p-wrap", WRAP) as never);
    expect(wrap).toEqual({ product_id: "p-wrap", title: "Qablaşdırma", options: [
      { variant_id: "v-std", label: "Standart", price: 0 },
      { variant_id: "v-box", label: "Premium qutu", price: 12 },
    ] });
  });

  it("offers none when nothing is picked, the product is gone or archived, or no variant is active", async () => {
    expect(await loadRecipientWrap(wrapDb(null, WRAP) as never)).toBeNull();
    expect(await loadRecipientWrap(wrapDb("", WRAP) as never)).toBeNull();
    expect(await loadRecipientWrap(wrapDb("p-wrap", null) as never)).toBeNull();
    expect(await loadRecipientWrap(wrapDb("p-wrap", { ...WRAP, status: "archived" }) as never)).toBeNull();
    const allArchived = { ...WRAP, product_variants: WRAP.product_variants.map((v) => ({ ...v, archived_at: "2026-12-30T10:00:00Z" })) };
    expect(await loadRecipientWrap(wrapDb("p-wrap", allArchived) as never)).toBeNull();
  });

  it("gives the order line only for a current choice", async () => {
    expect(await wrapOrderItem(wrapDb("p-wrap", WRAP) as never, "v-box")).toEqual({ product_id: "p-wrap", variant_id: "v-box", quantity: 1 });
    expect(await wrapOrderItem(wrapDb("p-wrap", WRAP) as never, "v-old")).toBeNull();
    expect(await wrapOrderItem(wrapDb("p-wrap", WRAP) as never, "v-vase")).toBeNull();
    expect(await wrapOrderItem(wrapDb(null, WRAP) as never, "v-box")).toBeNull();
  });
});

function quoteDb(coupon: unknown = null) {
  return {
    from: (table: string) => {
      if (table === "products") return { select: () => ({ in: async () => ({ data: [VASE, WRAP] }) }) };
      if (table === "product_variant_availability") return { select: () => ({ in: async () => ({ data: [] }) }) };
      if (table === "coupons") return { select: () => ({ eq: () => ({ eq: () => ({ maybeSingle: async () => ({ data: coupon }) }) }) }) };
      return { select: () => ({ maybeSingle: async () => ({ data: { delivery_fee_azn: null, free_delivery_threshold_azn: null } }) }) };
    },
  };
}

describe("quoteOrder with the gift's packaging", () => {
  it("adds the hidden packaging as a line, a free one too", async () => {
    const paid = await quoteOrder(quoteDb() as never, {
      items: [{ product_id: "p-vase", quantity: 1 }],
      wrapItem: { product_id: "p-wrap", variant_id: "v-box", quantity: 1 },
      displayedTotal: 62,
    });
    expect(paid.ok).toBe(true);
    if (!paid.ok) return;
    expect(paid.quote.subtotal).toBe(62);
    expect(paid.quote.items[1]).toMatchObject({ product_id: "p-wrap", variant_id: "v-box", product_price_snapshot: 12, variant_title_snapshot: "Premium qutu" });

    const free = await quoteOrder(quoteDb() as never, {
      items: [{ product_id: "p-vase", quantity: 1 }],
      wrapItem: { product_id: "p-wrap", variant_id: "v-std", quantity: 1 },
      displayedTotal: 50,
    });
    expect(free.ok && free.quote.items[1]?.line_total).toBe(0);
  });

  it("still refuses the hidden packaging product as an ordinary cart line", async () => {
    const res = await quoteOrder(quoteDb() as never, {
      items: [{ product_id: "p-wrap", variant_id: "v-box", quantity: 1 }],
      displayedTotal: 12,
    });
    expect(res).toMatchObject({ ok: false, status: 409, body: { error: "product_not_for_sale" } });
  });

  it("leaves the packaging out of the coupon and its minimum", async () => {
    const coupon = { id: "c-10", code: "TEN", discount_type: "percentage", discount_value: 10, min_order_amount: 55, is_active: true, expires_at: null, max_uses: null, used_count: 0 };
    const below = await quoteOrder(quoteDb(coupon) as never, {
      items: [{ product_id: "p-vase", quantity: 1 }],
      wrapItem: { product_id: "p-wrap", variant_id: "v-box", quantity: 1 },
      couponCode: "TEN",
      displayedTotal: 62,
    });
    expect(below.ok && below.quote.discount).toBe(0);

    const met = await quoteOrder(quoteDb({ ...coupon, min_order_amount: null }) as never, {
      items: [{ product_id: "p-vase", quantity: 1 }],
      wrapItem: { product_id: "p-wrap", variant_id: "v-box", quantity: 1 },
      couponCode: "TEN",
      displayedTotal: 57,
    });
    expect(met.ok).toBe(true);
    if (!met.ok) return;
    expect(met.quote.discount).toBe(5);
    expect(met.quote.netGoods).toBe(57);
  });
});
