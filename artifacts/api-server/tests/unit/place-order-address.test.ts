import { describe, it, expect } from "vitest";
import { placeOrder, type PlaceOrderInput } from "../../src/lib/place-order";
import type { DbHandle } from "../../src/lib/store-db";

// #500 review (ba): online checkout passes the address details to the database as p_address.
function fakeDb() {
  const calls: Array<{ fn: string; args: Record<string, unknown> }> = [];
  const db = { rpc: async (fn: string, args: Record<string, unknown>) => { calls.push({ fn, args }); return { data: null, error: null }; } };
  return { db: db as unknown as DbHandle, calls };
}

const input: PlaceOrderInput = {
  orderId: "o1", userId: "u1", customerName: "Aysel", customerPhone: "+994501112233", deliveryAddress: "Nizami 3",
  notes: null, subtotal: 10, discount: 0, deliveryFee: null, total: 10, couponId: null, items: [],
};

describe("placeOrder address details", () => {
  it("sends the filled details, trimmed, to place_order", async () => {
    const { db, calls } = fakeDb();
    await placeOrder(db, { ...input, addressDetails: { building: " 12A ", entrance: "" } });
    expect(calls[0]!.fn).toBe("place_order");
    expect(calls[0]!.args.p_address).toEqual({ building: "12A" });
  });

  it("sends them to place_order_with_delivery on a store with delivery methods", async () => {
    const { db, calls } = fakeDb();
    await placeOrder(db, { ...input, addressDetails: { floor: "5" }, delivery: { city: "Bakı", methodId: "m1" } });
    expect(calls[0]!.fn).toBe("place_order_with_delivery");
    expect(calls[0]!.args.p_address).toEqual({ floor: "5" });
  });

  it("sends the map pin with the address (#502)", async () => {
    const { db, calls } = fakeDb();
    await placeOrder(db, { ...input, location: { lat: 40.4093, lng: 49.8671, source: "pin" } });
    expect(calls[0]!.args.p_address).toEqual({ lat: 40.4093, lng: 49.8671, address_source: "pin" });
  });

  it("leaves p_address out when no detail is given", async () => {
    const { db, calls } = fakeDb();
    await placeOrder(db, input);
    expect(calls[0]!.args.p_address).toBeUndefined();
  });
});
