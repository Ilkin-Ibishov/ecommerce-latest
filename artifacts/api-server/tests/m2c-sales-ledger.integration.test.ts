import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { createClient } from "@supabase/supabase-js";
import { randomUUID } from "node:crypto";
import { DEFAULT_STORE_ID } from "./helpers/store.js";
import { createCourier, giveOrderCourier, removeCourier } from "./helpers/courier.js";

/**
 * M2c sales against the live ledger (migrations 20261111110000 and 20261111110100):
 * - fulfil_reservation succeeds end to end (its 'reservation' reference_type used to
 *   violate stock_movements_reference_type_check, so every pick-up rolled back);
 * - both sale paths leave a stock_movement_costs row, so the margin report sees the
 *   sale without waiting for the next replay.
 * Runs in CI `integration-e2e` (api-integration project).
 */
// Untyped: the generated Database types predate these RPCs' current signatures.
const db = createClient(process.env.SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, {
  global: { headers: { "x-store-id": DEFAULT_STORE_ID } },
  auth: { autoRefreshToken: false, persistSession: false },
});

let actorId: string;
let variantId: string;
let productId: string;
let reservationId: string;

async function costRowFor(reference: string, reason: string) {
  const { data: mv, error } = await db
    .from("stock_movements")
    .select("id")
    .eq("variant_id", variantId)
    .eq("reason", reason)
    .eq("reference_id", reference)
    .single();
  expect(error).toBeNull();
  const { data: cost } = await db.from("stock_movement_costs").select("movement_id").eq("movement_id", mv!.id);
  return cost ?? [];
}

beforeAll(async () => {
  // The oldest user (a standing one): other files make and delete users while this one runs.
  const { data: user, error: userErr } = await db.from("users").select("id").eq("store_id", DEFAULT_STORE_ID)
    .order("created_at", { ascending: true }).limit(1).single();
  if (userErr || !user) throw new Error(`No user to act as: ${userErr?.message}`);
  actorId = user.id;

  const stamp = Date.now();
  const { data: product, error: prodErr } = await db
    .from("products")
    .insert({ slug: `m2c-sales-int-${stamp}`, price: 10, stock: 0 })
    .select("id")
    .single();
  if (prodErr || !product) throw new Error(`product: ${prodErr?.message}`);
  productId = product.id;
  // Ledger rows are append-only, so this product stays in the test project for good.
  // A translation keeps it harmless to storefront E2E tests that list it.
  await db.from("product_translations").insert({ product_id: product.id, lang_code: "az", title: "M2c Satış Test Məhsulu" });

  const { data: variant, error: varErr } = await db
    .from("product_variants")
    .insert({ product_id: product.id, sku: `M2C-SALES-${stamp}`, price: 10, on_hand: 0 })
    .select("id")
    .single();
  if (varErr || !variant) throw new Error(`variant: ${varErr?.message}`);
  variantId = variant.id;

  // #321: stock cannot come in on a variant with no cost.
  const { error: costErr } = await db.rpc("set_opening_cost", { p_variant_id: variantId, p_cost: 1 });
  if (costErr) throw new Error(`opening cost: ${costErr.message}`);

  const { error: openErr } = await db.from("stock_movements").insert({
    variant_id: variantId, quantity_delta: 5, reason: "opening_balance", reference_type: "manual", actor_id: actorId,
  });
  if (openErr) throw new Error(`opening balance: ${openErr.message}`);

  const { data: res, error: resErr } = await db
    .from("reservations")
    .insert({
      reservation_number: `RES-INT-${stamp}`, variant_id: variantId, quantity: 1,
      customer_name: "Test", customer_phone: "+994000000000",
      agreed_price: 10, paid_amount: 4, created_by: actorId,
    })
    .select("id")
    .single();
  if (resErr || !res) throw new Error(`reservation: ${resErr?.message}`);
  reservationId = res.id;
});

afterAll(async () => {
  if (reservationId) await db.from("reservations").delete().eq("id", reservationId);
});

describe("M2c sales against the live ledger", () => {
  it("fulfil_reservation posts the pick-up and values it", async () => {
    const { error } = await db.rpc("fulfil_reservation", {
      p_reservation_id: reservationId, p_actor_id: actorId, p_final_payment: 6,
    });
    expect(error).toBeNull();

    const { data: res } = await db.from("reservations").select("status, paid_amount, counter_sale_id").eq("id", reservationId).single();
    expect(res).toMatchObject({ status: "fulfilled", paid_amount: 10 });
    // S4 (rule §5): the pick-up is a till sale, so its movement sits on the counter sale the hold links to.
    expect(res?.counter_sale_id).toEqual(expect.any(String));
    expect(await costRowFor(res!.counter_sale_id, "counter_sale")).toHaveLength(1);
  });

  // S4: an online order holds its units when placed and its online_sale is written at courier assignment
  // (decrement_order_stock is gone), so the order is placed and walked to ready_for_dispatch.
  it("courier assignment values the online sale", async () => {
    const orderId = randomUUID();
    const { error: placeErr } = await db.rpc("place_order", {
      p_order_id: orderId, p_user_id: actorId, p_customer_name: "Test", p_customer_phone: "+994000000000",
      p_delivery_address: "Baku", p_subtotal: 10, p_discount: 0, p_total: 15,
      p_items: [{ product_id: productId, variant_id: variantId, quantity: 1, product_price_snapshot: 10,
        product_title_snapshot: "M2c", line_total: 10 }],
      p_notes: null, p_delivery_fee: 5, p_coupon_id: null,
    });
    expect(placeErr).toBeNull();
    // A store with a courier needs one on a method-less delivery order (DL023); other files keep couriers here.
    const courierId = await createCourier();
    try {
      await giveOrderCourier(orderId, courierId);
      for (const status of ["phone_verified", "ready_for_dispatch"]) {
        const { error } = await db.rpc("set_order_status", { p_order: orderId, p_status: status, p_actor: actorId });
        expect(error).toBeNull();
      }
      expect(await costRowFor(orderId, "online_sale")).toHaveLength(1);
    } finally {
      await removeCourier(courierId);
    }
  });
});
