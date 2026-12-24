import { describe, expect, it } from "vitest";
import { isCalendarDate, isDeliveryTimeOk, scheduleArg, scheduleOf } from "../../src/lib/delivery-time";
import { mapDbError } from "../../src/lib/db-error";
import { placeOrder, type PlaceOrderInput } from "../../src/lib/place-order";
import type { DbHandle } from "../../src/lib/store-db";
import { chooseDelivery, type DeliveryMethodRow } from "../../src/services/delivery-methods";

// #506, #508: the customer's time answer on its way to the database, and the refusals on their way back. Which days and
// hours are possible is decided in SQL (supabase/tests/delivery_*.test.sql).
const SLOT = "11111111-1111-4111-8111-111111111111";

describe("the time answer", () => {
  it("knows a real calendar day", () => {
    expect(isCalendarDate("2026-12-31")).toBe(true);
    expect(isCalendarDate("2028-02-29")).toBe(true);
    for (const bad of ["2026-02-31", "2026-13-01", "2026-1-5", "31.12.2026", "", "2026-12-31T00:00:00Z"]) {
      expect(isCalendarDate(bad)).toBe(false);
    }
  });

  it("needs a day only when the customer chose one; no answer is still allowed", () => {
    expect(isDeliveryTimeOk(undefined)).toBe(true);
    expect(isDeliveryTimeOk(null)).toBe(true);
    expect(isDeliveryTimeOk({ choice: "asap" })).toBe(true);
    expect(isDeliveryTimeOk({ choice: "date", date: "2026-12-31" })).toBe(true);
    expect(isDeliveryTimeOk({ choice: "date" })).toBe(false);
    expect(isDeliveryTimeOk({ choice: "date", date: "2026-02-31" })).toBe(false);
  });

  it("becomes the p_schedule argument, and drops a day sent with asap", () => {
    expect(scheduleArg(undefined)).toBeUndefined();
    expect(scheduleArg({ choice: "asap", date: "2026-12-31", slot_id: SLOT })).toEqual({ choice: "asap" });
    expect(scheduleArg({ choice: "date", date: "2026-12-31" })).toEqual({ choice: "date", date: "2026-12-31" });
    expect(scheduleArg({ choice: "date", date: "2026-12-31", slot_id: SLOT })).toEqual({ choice: "date", date: "2026-12-31", slot_id: SLOT });
  });

  it("answers the hours as HH:MM and an old order as empty fields", () => {
    expect(scheduleOf({ promised_from: "2026-12-31", promised_to: "2026-12-31", delivery_time_choice: "date", delivery_slot_start: "10:00:00", delivery_slot_end: "14:30:00" }))
      .toEqual({ promised_from: "2026-12-31", promised_to: "2026-12-31", delivery_time_choice: "date", delivery_slot_start: "10:00", delivery_slot_end: "14:30" });
    expect(scheduleOf(null)).toEqual({ promised_from: null, promised_to: null, delivery_time_choice: null, delivery_slot_start: null, delivery_slot_end: null });
  });
});

describe("placing an order with a time", () => {
  const input: PlaceOrderInput = {
    orderId: "o1", userId: "u1", customerName: "Aysel", customerPhone: "+994501112233", deliveryAddress: "Mağazadan götürmə",
    notes: null, subtotal: 10, discount: 0, deliveryFee: 0, total: 10, couponId: null, items: [],
    delivery: { city: null, methodId: "m1" },
  };
  const fakeDb = (error: { code: string; message: string } | null = null) => {
    const calls: Array<{ fn: string; args: Record<string, unknown> }> = [];
    const db = { rpc: async (fn: string, args: Record<string, unknown>) => { calls.push({ fn, args }); return { data: null, error }; } };
    return { db: db as unknown as DbHandle, calls };
  };

  it("passes the answer on", async () => {
    const { db, calls } = fakeDb();
    await placeOrder(db, { ...input, deliveryTime: { choice: "date", date: "2026-12-31", slot_id: SLOT } });
    expect(calls[0]).toMatchObject({ fn: "place_order_with_delivery", args: { p_schedule: { choice: "date", date: "2026-12-31", slot_id: SLOT } } });
  });

  it("sends a pickup's empty city as null: the function has no default, so leaving it out would not find it", async () => {
    const { db, calls } = fakeDb();
    await placeOrder(db, input);
    expect(JSON.parse(JSON.stringify(calls[0]!.args))).toMatchObject({ p_city: null });
    expect(calls[0]!.args.p_schedule).toBeUndefined();
  });

  it("leaves a store without delivery methods on place_order, with no time", async () => {
    const { db, calls } = fakeDb();
    await placeOrder(db, { ...input, delivery: null, deliveryTime: { choice: "asap" } });
    expect(calls[0]!.fn).toBe("place_order");
    expect(calls[0]!.args).not.toHaveProperty("p_schedule");
  });

  it.each([
    ["OR020", 400, "delivery_date_too_far"],
    ["OR021", 409, "delivery_date_unavailable"],
    ["OR022", 409, "delivery_slot_full"],
  ])("answers %s as %i %s at checkout and on the staff routes", async (code, status, error) => {
    const { db } = fakeDb({ code, message: `${code}: refused` });
    expect(await placeOrder(db, input)).toEqual({ ok: false, status, body: { error, code } });
    expect(mapDbError({ code, message: `${code}: refused` })).toMatchObject({ status, body: { error } });
  });
});

describe("pickup needs no city (#508)", () => {
  const method = (over: Partial<DeliveryMethodRow> = {}): DeliveryMethodRow => ({
    id: "m1", name: "Kuryer", price: 5, free_over: null, eta_min_days: 1, eta_max_days: 2, reach_all: false, is_pickup: false,
    kind: "own_courier", default_carrier_name: null, is_active: true, position: 0, cities: ["Bakı"], ...over,
  });
  const pickup = method({ id: "p1", name: "Mağazadan götürmə", price: 0, reach_all: true, is_pickup: true, kind: "pickup", cities: [] });

  it("takes a pickup without a city, and still asks a delivery for one", () => {
    expect(chooseDelivery([method(), pickup], null, "p1", 50)).toMatchObject({ kind: "ok", fee: 0, city: null });
    expect(chooseDelivery([method(), pickup], "", "p1", 50)).toMatchObject({ kind: "ok", city: null });
    expect(chooseDelivery([method(), pickup], null, "m1", 50)).toMatchObject({ kind: "refused", status: 400, body: { error: "delivery_required" } });
  });

  it("keeps the city of a caller that still sends one", () => {
    expect(chooseDelivery([method(), pickup], "Bakı", "p1", 50)).toMatchObject({ kind: "ok", city: "Bakı" });
  });
});
