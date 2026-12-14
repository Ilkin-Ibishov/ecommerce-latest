import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { randomUUID } from "node:crypto";
import { expect } from "vitest";

/** Documents for s4-concurrency.integration.test.ts, written through PostgREST as Express does. */
export const STORE = "00000000-0000-4000-8000-000000000001";
export const client = () => createClient(process.env.SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, {
  global: { headers: { "x-store-id": STORE } }, auth: { persistSession: false },
});

export type Result = { data: unknown; error: { code?: string; message: string } | null };
const stamp = () => `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

/** A till sale of one unit of each item, lines in the order given. */
export function sale(variants: string[]) {
  const lines = variants.map((v, i) => ({
    line_no: i + 1, variant_id: v, quantity: 1, charged_unit_price: 10, bundle_id: null, net_line_total: 10,
  }));
  const total = 10 * variants.length;
  return { id: randomUUID(), sold_at: new Date().toISOString(), payment_method: "cash", note: null,
    displayed_total: total, bundle_discount: 0, owner_discount: 0, total_amount: total, lines };
}
export const postSale = (db: SupabaseClient, actor: string, variants: string[]) => {
  const s = sale(variants);
  return db.rpc("post_counter_sale", { p_sale: s, p_payload_hash: `h-${s.id}`, p_session_user: actor }) as PromiseLike<Result>;
};

export async function onHand(db: SupabaseClient, v: string): Promise<number> {
  return Number((await db.from("product_variants").select("on_hand").eq("id", v).single()).data!.on_hand);
}

/** place_order items for one unit of each item; read before the race so the call starts at once. */
export async function orderItems(db: SupabaseClient, variants: string[]) {
  const { data: rows } = await db.from("product_variants").select("id, product_id").in("id", variants);
  return variants.map((v) => ({
    product_id: rows!.find((r) => r.id === v)!.product_id, variant_id: v, quantity: 1,
    product_price_snapshot: 10, product_title_snapshot: "S4 concurrency", line_total: 10,
  }));
}
export function placeOrder(db: SupabaseClient, actor: string, id: string, items: unknown[]): PromiseLike<Result> {
  const n = items.length * 10;
  return db.rpc("place_order", {
    p_order_id: id, p_user_id: actor, p_customer_name: "Test", p_customer_phone: "+994501234567",
    p_delivery_address: "Baku", p_subtotal: n, p_discount: 0, p_total: n + 5, p_delivery_fee: 5, p_items: items,
  }) as PromiseLike<Result>;
}
export const setStatus = (db: SupabaseClient, actor: string, order: string, status: string) =>
  db.rpc("set_order_status", { p_order: order, p_status: status, p_actor: actor }) as PromiseLike<Result>;

/** A draft goods receipt of `qty` units of each item, lines in the order given, at unit cost 2. */
export async function draftReceipt(db: SupabaseClient, actor: string, variants: string[], qty: number): Promise<string> {
  const { data: r, error } = await db.from("goods_receipts")
    .insert({ receipt_number: `GR-S4C-${stamp()}`, created_by: actor }).select("id").single();
  expect(error).toBeNull();
  for (const [i, v] of variants.entries()) {
    const { data: line, error: lErr } = await db.from("goods_receipt_lines")
      .insert({ receipt_id: r!.id, variant_id: v, quantity: qty, sort_order: i }).select("id").single();
    expect(lErr).toBeNull();
    expect((await db.from("goods_receipt_line_costs").insert({ line_id: line!.id, unit_cost: 2 })).error).toBeNull();
  }
  return r!.id as string;
}
export const postReceipt = (db: SupabaseClient, actor: string, id: string) =>
  db.rpc("post_goods_receipt", { p_receipt_id: id, p_actor_id: actor }) as PromiseLike<Result>;
export const reverseReceipt = (db: SupabaseClient, actor: string, id: string) =>
  db.rpc("reverse_goods_receipt", { p_receipt_id: id, p_actor_id: actor }) as PromiseLike<Result>;

/** A draft stocktake that counts `counted` of each item; its snapshot is taken now. */
export async function draftStocktake(db: SupabaseClient, actor: string, variants: string[], counted: number): Promise<string> {
  const { data: st, error } = await db.from("stocktakes")
    .insert({ title: `S4 concurrency ${stamp()}`, created_by: actor }).select("id").single();
  expect(error).toBeNull();
  for (const v of variants) {
    const { error: lErr } = await db.from("stocktake_lines")
      .insert({ stocktake_id: st!.id, variant_id: v, counter_id: actor, counted_quantity: counted });
    expect(lErr).toBeNull();
  }
  return st!.id as string;
}
export const postStocktake = (db: SupabaseClient, actor: string, id: string) =>
  db.rpc("post_stocktake", { p_stocktake_id: id, p_actor_id: actor }) as PromiseLike<Result>;

/**
 * No call may fail with a deadlock, and verify_stock_integrity (store from the header, so under the store's
 * claims) reports nothing for the round's items. Only those items: the test database is shared with every other
 * test file, and a row another file left is not this race's outcome.
 */
export async function expectSound(db: SupabaseClient, results: Result[], variants: string[]) {
  for (const r of results) expect(r.error?.code, r.error?.message).not.toBe("40P01");
  const { data, error } = await db.rpc("verify_stock_integrity");
  expect(error).toBeNull();
  expect((data as { variant_id: string }[]).filter((row) => variants.includes(row.variant_id))).toEqual([]);
}
