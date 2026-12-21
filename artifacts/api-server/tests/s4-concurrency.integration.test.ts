import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { randomUUID } from "node:crypto";
import { loginTestUser, type AuthSession } from "./helpers/auth.js";
import { cleanupTestUser } from "./helpers/cleanup.js";
import { generatePhone } from "./helpers/isolation.js";
import { createStockedVariant } from "./helpers/stocked-variant.js";
import { createCourier, giveOrderCourier, removeCourier } from "./helpers/courier.js";
import {
  client, postSale, onHand, orderItems, placeOrder, setStatus, draftReceipt, postReceipt, reverseReceipt,
  draftStocktake, postStocktake, expectSound, type Result,
} from "./helpers/s4-concurrency.js";

/**
 * S4 WP4 (AC 22-24, S3 item 16): stock writers called at the same moment, from two supabase-js clients, each
 * call its own PostgREST transaction (no Express retry on 40P01, so a deadlock surfaces). 20 rounds each; no call
 * may deadlock, each race ends in one consistent outcome, and verify_stock_integrity reports nothing for the
 * round's items. Needs the API server only to sign in the owner (CI integration-e2e).
 *
 * Lock order (docs/archive/design-notes/s4-stock-flows.md): 1. the document row FOR UPDATE, 2. the variants ORDER BY id
 * FOR UPDATE before the first movement, movements inserted ORDER BY variant_id, 3. cost rows (the cost engine,
 * per movement, after its variant is locked). Review of every function that inserts stock_movements (grep
 * "INSERT INTO public.stock_movements", latest definition of each, as of 20261214130500 plus WP3's 120300):
 * - post_counter_sale: variants by id, then the new sale (no other session can see it). OK.
 * - post_pending_counter_sale: sale, variants by id; inserts by line_no, all variants already locked. OK.
 * - void_counter_sale: sale, variants by id, inserts by variant_id. OK.
 * - post_goods_receipt: receipt, then movements in line order with no variant lock, so the on-hand trigger
 *   locked variants in line order. Fixed in 20261214130400 (variants by id, inserts by variant_id).
 * - reverse_goods_receipt: receipt, then read on hand unlocked. Fixed in 20261214130300 (variants by id
 *   before the short check, inserts by variant_id).
 * - post_stocktake (WP3, 20261214120300): stocktake, variants by id, opening costs, inserts by variant_id. OK.
 * - assign_order_stock (via set_order_status): order, its holds by id, variants by id, inserts by
 *   variant_id. Holds are the order's document rows; fulfil_reservation also takes hold then variant. OK.
 * - restock_legacy_order (via set_order_status): order, then each variant locked inside the loop, one by one
 *   in variant_id order. No cycle (ascending ids, a cost row is only taken under its variant), but against the
 *   rule; fixed in 20261214130500 (all variants by id before the loop).
 * - fulfil_reservation: hold, its variant. One variant. OK.
 * - receive_courier_units: its courier line (lock_courier_line), its variant. One variant. OK.
 * - set_variant_stock_safe, increment_stock, decrement_stock_safe: no document, one variant each. OK.
 * - admin_save_product: the opening movement of a variant created in the same call. No contention.
 * place_order writes no movement but locks the order's variants by id before its holds (AC 23).
 */
const ROUNDS = 20;
const a = client();
const b = client();
let session: AuthSession;
let actor: string;

beforeAll(async () => {
  session = await loginTestUser(`http://localhost:${process.env.PORT || "5000"}`, generatePhone());
  actor = session.userId;
  // reverse_goods_receipt is the owner's (ST076); the sales and the stocktake take any staff actor.
  expect((await a.from("users").update({ role: "admin" }).eq("id", actor)).error).toBeNull();
});

afterAll(async () => {
  if (!session) return;
  await a.from("users").update({ role: "customer" }).eq("id", actor);
  await cleanupTestUser(actor);
});

const status = (r: { data: unknown }) => (r.data as { status?: string } | null)?.status;

describe("S4 stock writers at the same moment", () => {
  it("AC22: two till sales of the last unit: one posts, one waits for the owner", { timeout: 120_000 }, async () => {
    for (let i = 0; i < ROUNDS; i++) {
      const v = await createStockedVariant(a, actor, 1);
      const [x, y] = await Promise.all([postSale(a, actor, [v]), postSale(b, actor, [v])]);
      expect(x.error).toBeNull();
      expect(y.error).toBeNull();
      expect([status(x), status(y)].sort()).toEqual(["needs_owner", "posted"]);
      expect(await onHand(a, v)).toBe(0);
      await expectSound(a, [x, y], [v]);
    }
  });

  it("AC23: a till sale against an order for the last unit", { timeout: 120_000 }, async () => {
    const outcomes = { saleFirst: 0, orderFirst: 0 };
    for (let i = 0; i < ROUNDS; i++) {
      const v = await createStockedVariant(a, actor, 1);
      const orderId = randomUUID();
      const items = await orderItems(b, [v]);
      // Which call is sent first alternates, so both outcomes come up over the rounds. placeOrder is the slower
      // call, so on a fast machine the sale won every race; sent second, the sale now waits a little longer each
      // round (0-90 ms), so the order also arrives first in some rounds while the early rounds stay true races.
      const sale = () => postSale(a, actor, [v]);
      const order = () => placeOrder(b, actor, orderId, items);
      const lag = (ms: number) => new Promise((r) => setTimeout(r, ms));
      const [s, o] = i % 2
        ? await Promise.all([sale(), order()])
        : (await Promise.all([order(), lag(i * 5).then(sale)])).reverse();
      expect(s.error).toBeNull();
      expect(status(s)).toBe("posted");
      const { data: line } = await a.from("counter_sale_lines").select("reservation_override")
        .eq("sale_id", (s.data as { id: string }).id).single();
      if (o.error) {
        // The sale took the unit first: the order is refused and nothing of it is saved.
        expect(o.error.code).toBe("ST014");
        expect(line!.reservation_override).toBe(false);
        expect((await a.from("orders").select("id").eq("id", orderId)).data).toEqual([]);
        outcomes.saleFirst++;
      } else {
        // The order held the unit first: the till sale still posts, marked as eating into the hold.
        expect(line!.reservation_override).toBe(true);
        expect((await setStatus(a, actor, orderId, "cancelled")).error).toBeNull();
        outcomes.orderFirst++;
      }
      expect(await onHand(a, v)).toBe(0);
      await expectSound(a, [s, o], [v]);
    }
    // Audit finding 9: the proof holds only if both orders of arrival really happened over the rounds.
    expect(outcomes.saleFirst).toBeGreaterThan(0);
    expect(outcomes.orderFirst).toBeGreaterThan(0);
  });

  it("AC24: assignment, a till sale, a stocktake and a receipt on the same two items never deadlock", { timeout: 180_000 }, async () => {
    for (let i = 0; i < ROUNDS; i++) {
      const [x, y] = [await createStockedVariant(a, actor, 5), await createStockedVariant(a, actor, 5)];
      const [lo, hi] = [x, y].sort();
      const orderId = randomUUID();
      expect((await placeOrder(a, actor, orderId, await orderItems(a, [lo, hi]))).error).toBeNull();
      expect((await setStatus(a, actor, orderId, "phone_verified")).error).toBeNull();
      const stocktake = await draftStocktake(a, actor, [hi, lo], 6);
      const receipt = await draftReceipt(a, actor, [hi, lo], 2);
      // A store with a courier needs one on a method-less delivery order (DL023); other files keep couriers here.
      const courierId = await createCourier();
      await giveOrderCourier(orderId, courierId);

      let results: Result[];
      try {
        results = await Promise.all([
          setStatus(a, actor, orderId, "ready_for_dispatch"),
          postSale(b, actor, [hi, lo]),
          postStocktake(a, actor, stocktake),
          postReceipt(b, actor, receipt),
        ]);
      } finally {
        await removeCourier(courierId);
      }
      for (const r of results) expect(r.error, r.error?.message).toBeNull();
      expect(status(results[1])).toBe("posted");
      // 5 - 1 (courier) - 1 (till) + 1 (counted 6 over a snapshot of 5) + 2 (receipt), in any order.
      expect([await onHand(a, lo), await onHand(a, hi)]).toEqual([6, 6]);
      await expectSound(a, results, [lo, hi]);
    }
  });

  it("S3 item 16: a till sale and the cancel of the receipt that brought the goods", { timeout: 180_000 }, async () => {
    for (let i = 0; i < ROUNDS; i++) {
      // One unit before the receipt, so a sale first leaves the items not short and the Cin7 rule decides.
      const [x, y] = [await createStockedVariant(a, actor, 1), await createStockedVariant(a, actor, 1)];
      const [lo, hi] = [x, y].sort();
      const receipt = await draftReceipt(a, actor, [hi, lo], 1);
      expect((await postReceipt(a, actor, receipt)).error).toBeNull();

      const [s, r] = await Promise.all([postSale(a, actor, [hi, lo]), reverseReceipt(b, actor, receipt)]);
      expect(s.error).toBeNull();
      expect(status(s)).toBe("posted");
      const { data: doc } = await a.from("goods_receipts").select("status").eq("id", receipt).single();
      if (r.error) {
        // The sale went first: goods of the receipt went out after it, so the cancel is refused (Cin7 rule).
        expect(r.error.code).toBe("ST063");
        expect(doc!.status).toBe("posted");
        expect([await onHand(a, lo), await onHand(a, hi)]).toEqual([1, 1]);
      } else {
        // The cancel went first: the goods went back to the supplier, then the sale took the unit from before.
        expect(doc!.status).toBe("reversed");
        expect([await onHand(a, lo), await onHand(a, hi)]).toEqual([0, 0]);
      }
      await expectSound(a, [s, r], [lo, hi]);
    }
  });
});
