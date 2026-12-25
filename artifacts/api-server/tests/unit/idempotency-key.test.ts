// Stock audit AR-13: retries with the same Idempotency-Key map to the same row id, and nothing else does.
import { describe, expect, it } from "vitest";
import type { Request } from "express";
import {
  idForAttempt,
  isDuplicateOf,
  readIdempotencyKey,
  uuidV5,
} from "../../src/lib/idempotency";
import { findOrderReplay } from "../../src/lib/order-replay";

const reqWith = (key?: string) => ({ get: (h: string) => (h === "idempotency-key" ? key : undefined) }) as unknown as Request;
const KEY = "0b6f3c1e-8a2d-4f5b-9c7e-1d2a3b4c5d6e";

describe("uuidV5", () => {
  it("matches the RFC 4122 example (DNS namespace, www.example.com)", () => {
    expect(uuidV5("www.example.com", "6ba7b810-9dad-11d1-80b4-00c04fd430c8")).toBe("2ed6657d-e927-568b-95e1-2665a8aea6a2");
  });
});

describe("readIdempotencyKey", () => {
  it("treats a missing or empty header as no key", () => {
    expect(readIdempotencyKey(reqWith())).toEqual({ ok: true, key: null });
    expect(readIdempotencyKey(reqWith("  "))).toEqual({ ok: true, key: null });
  });
  it("accepts a UUID in any case", () => {
    expect(readIdempotencyKey(reqWith(KEY.toUpperCase()))).toEqual({ ok: true, key: KEY });
  });
  it("refuses a malformed key with 400", () => {
    expect(readIdempotencyKey(reqWith("retry-1"))).toMatchObject({ ok: false, status: 400 });
  });
});

describe("idForAttempt", () => {
  it("gives the same id for a retry of the same attempt", () => {
    expect(idForAttempt("order", "s1", "u1", KEY)).toBe(idForAttempt("order", "s1", "u1", KEY));
  });
  it("gives a different id for another store, user, action or key", () => {
    const base = idForAttempt("order", "s1", "u1", KEY);
    expect(idForAttempt("order", "s2", "u1", KEY)).not.toBe(base);
    expect(idForAttempt("order", "s1", "u2", KEY)).not.toBe(base);
    expect(idForAttempt("stock_adjust", "s1", "u1", KEY)).not.toBe(base);
    expect(idForAttempt("order", "s1", "u1", "1b6f3c1e-8a2d-4f5b-9c7e-1d2a3b4c5d6e")).not.toBe(base);
  });
});

describe("isDuplicateOf", () => {
  it("matches only a unique violation on the named constraint", () => {
    const dup = { code: "23505", message: 'duplicate key value violates unique constraint "orders_pkey"' };
    expect(isDuplicateOf(dup, "orders_pkey")).toBe(true);
    expect(isDuplicateOf(dup, "stock_movements_pkey")).toBe(false);
    expect(isDuplicateOf({ code: "ST014", message: "orders_pkey" }, "orders_pkey")).toBe(false);
    expect(isDuplicateOf(null, "orders_pkey")).toBe(false);
  });
});

describe("findOrderReplay", () => {
  const db = (row: Record<string, unknown> | null) => {
    const b: any = { select: () => b, eq: () => b, maybeSingle: async () => ({ data: row, error: null }) };
    return { from: () => b } as any;
  };
  const row = { id: "o1", order_number: 1001, user_id: "u1", total_azn: "25.50", delivery_fee_azn: "3.00", promised_from: "2026-12-23", promised_to: "2026-12-24", delivery_time_choice: "asap" };

  it("returns none when the first attempt left no order", async () => {
    expect(await findOrderReplay(db(null), "o1", "u1", 25.5)).toEqual({ kind: "none" });
  });
  it("replays the first answer for the same user and total", async () => {
    expect(await findOrderReplay(db(row), "o1", "u1", 25.5)).toEqual({
      kind: "replay",
      body: { success: true, orderId: "o1", order_number: 1001, total: 25.5, delivery_fee: 3, replayed: true,
        promised_from: "2026-12-23", promised_to: "2026-12-24", delivery_time_choice: "asap", delivery_slot_start: null, delivery_slot_end: null },
    });
  });
  it("refuses a reused key with a different total", async () => {
    expect((await findOrderReplay(db(row), "o1", "u1", 30)).kind).toBe("conflict");
  });
  it("refuses a key that belongs to another user", async () => {
    expect((await findOrderReplay(db(row), "o1", "u2", 25.5)).kind).toBe("conflict");
  });
});
