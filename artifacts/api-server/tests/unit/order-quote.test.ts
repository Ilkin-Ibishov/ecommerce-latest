import { describe, expect, it } from "vitest";
import { quoteOrder, type OrderDb } from "../../src/services/order-quote";

type Rows = Record<string, any>;

/** Minimal chainable stand-in for the Supabase client: every filter returns the same builder. */
function fakeDb(tables: Rows): OrderDb {
  const builder = (data: any) => {
    const b: any = {
      select: () => b,
      in: () => b,
      eq: () => b,
      order: () => b,
      maybeSingle: async () => ({ data }),
      then: (resolve: (v: any) => void) => resolve({ data }),
    };
    return b;
  };
  return { from: (t: string) => builder(tables[t] ?? null) } as unknown as OrderDb;
}

const product = {
  id: "p1",
  price: 10,
  stock: 5,
  product_translations: [{ lang_code: "az", title: "Alma" }],
  product_variants: [{ id: "v1", price: 10, on_hand: 5, sku: "S1", is_default: true }],
};

const base = {
  items: [{ product_id: "p1", quantity: 2 }],
  displayedTotal: 20,
  displayedDeliveryFee: undefined as unknown,
};

describe("quoteOrder", () => {
  it("prices a cart and snapshots the line", async () => {
    const db = fakeDb({
      products: [product],
      product_variant_availability: [{ variant_id: "v1", available_quantity: 5 }],
      site_settings: null,
    });
    const r = await quoteOrder(db, base);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.quote.subtotal).toBe(20);
    expect(r.quote.deliveryFee).toBeNull();
    expect(r.quote.items[0]).toMatchObject({ variant_id: "v1", product_title_snapshot: "Alma", line_total: 20 });
  });

  it("rejects an unknown product with 400", async () => {
    const db = fakeDb({ products: [], product_variant_availability: [], site_settings: null });
    const r = await quoteOrder(db, base);
    expect(r).toMatchObject({ ok: false, status: 400 });
  });

  it("rejects when availability is lower than the quantity", async () => {
    const db = fakeDb({
      products: [product],
      product_variant_availability: [{ variant_id: "v1", available_quantity: 1 }],
      site_settings: null,
    });
    const r = await quoteOrder(db, base);
    expect(r).toMatchObject({ ok: false, status: 400, body: { error: "Insufficient stock" } });
  });

  it("returns 409 total_changed when the displayed total is stale", async () => {
    const db = fakeDb({
      products: [product],
      product_variant_availability: [{ variant_id: "v1", available_quantity: 5 }],
      site_settings: null,
    });
    const r = await quoteOrder(db, { ...base, displayedTotal: 15 });
    expect(r).toMatchObject({ ok: false, status: 409, body: { error: "total_changed", subtotal: 20 } });
  });

  it("applies an active coupon", async () => {
    const coupon = { id: "c1", discount_type: "fixed", discount_value: 5, min_order_amount: null, expires_at: null, max_uses: null, used_count: 0 };
    const db = fakeDb({
      products: [product],
      product_variant_availability: [{ variant_id: "v1", available_quantity: 5 }],
      site_settings: null,
      coupons: coupon,
    });
    const r = await quoteOrder(db, { ...base, couponCode: " save5 ", displayedTotal: 15 });
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.quote).toMatchObject({ discount: 5, couponId: "c1", netGoods: 15 });
  });

  it("#772 (§2): sells a hidden product by phone, never online, and refuses an archived one everywhere", async () => {
    const tables = (status: string) => fakeDb({
      products: [{ ...product, status }],
      product_variant_availability: [{ variant_id: "v1", available_quantity: 5 }],
      site_settings: null,
    });
    expect((await quoteOrder(tables("hidden"), { ...base, channel: "manual" })).ok).toBe(true);
    expect(await quoteOrder(tables("hidden"), base)).toMatchObject({ ok: false, status: 409, body: { error: "product_not_for_sale" } });
    expect(await quoteOrder(tables("archived"), { ...base, channel: "manual" }))
      .toMatchObject({ ok: false, status: 409, body: { error: "product_archived" } });
    expect(await quoteOrder(tables("archived"), base)).toMatchObject({ ok: false, status: 409, body: { error: "product_not_for_sale" } });
  });
});
