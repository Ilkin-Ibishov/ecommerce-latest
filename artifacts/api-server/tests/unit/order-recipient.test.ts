import { describe, it, expect } from "vitest";
import { recipientArg } from "../../src/lib/order-recipient";
import { placeOrder, type PlaceOrderInput } from "../../src/lib/place-order";
import type { DbHandle } from "../../src/lib/store-db";

// #287 G1: the checkout's gift part, checked and sent with the order in one database call.
function fakeDb(error: { code?: string; message?: string } | null = null) {
  const calls: Array<{ fn: string; args: Record<string, unknown> }> = [];
  const db = { rpc: async (fn: string, args: Record<string, unknown>) => { calls.push({ fn, args }); return { data: null, error }; } };
  return { db: db as unknown as DbHandle, calls };
}

const input: PlaceOrderInput = {
  orderId: "o1", userId: "u1", customerName: "Kamran", customerPhone: "+994501112233", deliveryAddress: "Nizami 3",
  notes: null, subtotal: 10, discount: 0, deliveryFee: 5, total: 15, couponId: null, items: [],
};

const ok = (body: Parameters<typeof recipientArg>[0]) => {
  const r = recipientArg(body);
  if (!r.ok) throw new Error("expected a valid gift");
  return r.gift;
};

describe("recipientArg", () => {
  it("trims the text, puts the phone in +994 form and defaults to the sender", () => {
    expect(ok({ recipient_name: " Leyla ", recipient_phone: "050 111 22 33", card_text: " Təbriklər ", card_from: "  " }))
      .toEqual({ recipient_name: "Leyla", recipient_phone: "+994501112233", card_text: "Təbriklər", card_from: null,
        payer: "sender", hide_prices: true, call_first: "sender" });
  });

  it("never hides the prices when the recipient pays", () => {
    expect(ok({ recipient_name: "Leyla", recipient_phone: "+994501112233", payer: "recipient", hide_prices: true }).hide_prices)
      .toBe(false);
  });

  it("keeps the buyer's choice to show the prices and who the courier calls first", () => {
    const g = ok({ recipient_name: "Leyla", recipient_phone: "+994501112233", hide_prices: false, call_first: "recipient" });
    expect([g.hide_prices, g.call_first]).toEqual([false, "recipient"]);
  });

  it("refuses a name of spaces and a phone the courier cannot call", () => {
    expect(recipientArg({ recipient_name: "   ", recipient_phone: "+994501112233" })).toEqual(
      { ok: false, body: { error: "recipient_invalid", field: "recipient_name" } });
    expect(recipientArg({ recipient_name: "Leyla", recipient_phone: "12" })).toEqual(
      { ok: false, body: { error: "recipient_invalid", field: "recipient_phone" } });
  });
});

describe("placeOrder with a gift", () => {
  const gift = ok({ recipient_name: "Leyla", recipient_phone: "+994501112233" });

  it("uses place_recipient_order with the delivery method on a store that has methods", async () => {
    const { db, calls } = fakeDb();
    await placeOrder(db, { ...input, gift, delivery: { city: "Bakı", methodId: "m1" } });
    expect(calls[0]!.fn).toBe("place_recipient_order");
    expect(calls[0]!.args).toMatchObject({ p_recipient: gift, p_city: "Bakı", p_method: "m1" });
  });

  it("uses place_recipient_order with no method on a store without methods", async () => {
    const { db, calls } = fakeDb();
    await placeOrder(db, { ...input, gift });
    expect(calls[0]!.fn).toBe("place_recipient_order");
    expect(calls[0]!.args.p_method).toBeUndefined();
  });

  it("keeps an order without a gift on place_order", async () => {
    const { db, calls } = fakeDb();
    await placeOrder(db, input);
    expect(calls[0]!.fn).toBe("place_order");
  });

  it("turns the database's gift refusals into plain answers", async () => {
    for (const [code, error] of [["OR027", "recipient_order_unavailable"], ["OR028", "recipient_invalid"], ["OR029", "recipient_needs_delivery"]]) {
      const { db } = fakeDb({ code });
      expect(await placeOrder(db, { ...input, gift })).toEqual({ ok: false, status: 400, body: { error, code } });
    }
  });
});
