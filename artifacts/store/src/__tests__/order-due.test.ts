import { describe, it, expect } from "vitest";
import { addCalendarDays } from "@workspace/common";
import { isOrderLate, orderDueFilter, parseOrderDueFilter } from "@/lib/order-due";

// #507: the due lists and the late rule. Days and hours are Asia/Baku, whatever the device's time zone.

type Row = Record<string, string | boolean | null>;

/** Reads the small part of PostgREST's logic-tree syntax that the late filter uses, against one row. */
function matches(row: Row, filter: string): boolean {
  const split = (body: string) => {
    const parts: string[] = [];
    let depth = 0;
    let quoted = false;
    let start = 0;
    for (let i = 0; i < body.length; i++) {
      const ch = body[i];
      if (ch === '"') quoted = !quoted;
      else if (!quoted && ch === "(") depth++;
      else if (!quoted && ch === ")") depth--;
      else if (!quoted && depth === 0 && ch === ",") {
        parts.push(body.slice(start, i));
        start = i + 1;
      }
    }
    return [...parts, body.slice(start)];
  };
  const one = (cond: string): boolean => {
    const group = /^(and|or)\((.*)\)$/.exec(cond);
    if (group) {
      const results = split(group[2]).map(one);
      return group[1] === "and" ? results.every(Boolean) : results.some(Boolean);
    }
    const [column, ...rest] = cond.split(".");
    const op = rest[0] === "not" ? `not.${rest[1]}` : rest[0];
    const raw = rest.slice(op.startsWith("not.") ? 2 : 1).join(".").replace(/^"|"$/g, "");
    const value = row[column];
    if (op === "is") return String(value) === raw;
    if (op === "not.in") return !raw.slice(1, -1).split(",").includes(String(value));
    if (value === null || value === undefined) return false;
    const [a, b] = column === "delivery_slot_start" ? [String(value).slice(0, 5), raw] : [String(value), raw];
    if (op === "eq") return a === b;
    if (op === "lt") return a < b;
    if (op === "lte") return a <= b;
    throw new Error(`unknown operator ${op}`);
  };
  return one(`or(${filter})`);
}

const base = {
  status: "phone_verified",
  is_pickup: false,
  delivery_time_choice: "date",
  promised_from: "2026-12-24",
  promised_to: "2026-12-24",
  delivery_slot_start: "14:00:00",
  delivery_slot_end: "18:00:00",
};

describe("order due lists (#507)", () => {
  it("reads only known lists from the URL", () => {
    expect(parseOrderDueFilter("today")).toBe("today");
    expect(parseOrderDueFilter("late")).toBe("late");
    expect(parseOrderDueFilter("yesterday")).toBe("");
    expect(parseOrderDueFilter(null)).toBe("");
  });

  it("counts calendar days across a month and a year", () => {
    expect(addCalendarDays("2026-12-31", 1)).toBe("2027-01-01");
    expect(addCalendarDays("2028-02-28", 1)).toBe("2028-02-29");
  });

  it("takes today and tomorrow from the Asia/Baku clock", () => {
    const before = process.env.TZ;
    try {
      for (const tz of ["America/Los_Angeles", "UTC", "Pacific/Auckland"]) {
        process.env.TZ = tz;
        // 19:59 UTC is 23:59 in Baku; 20:00 UTC is already the next day there.
        expect(orderDueFilter("today", new Date("2026-12-24T19:59:00Z"))[0]).toEqual({ kind: "eq", column: "promised_to", value: "2026-12-24" });
        expect(orderDueFilter("today", new Date("2026-12-24T20:00:00Z"))[0]).toEqual({ kind: "eq", column: "promised_to", value: "2026-12-25" });
        expect(orderDueFilter("tomorrow", new Date("2026-12-31T10:00:00Z"))[0]).toEqual({ kind: "eq", column: "promised_to", value: "2027-01-01" });
      }
    } finally {
      if (before === undefined) delete process.env.TZ; else process.env.TZ = before;
    }
  });

  it("marks late an ASAP estimate whose last day has passed, and an order that has left never", () => {
    const asap = { ...base, delivery_time_choice: "asap", promised_from: "2026-12-23", delivery_slot_start: null, delivery_slot_end: null };
    expect(isOrderLate(asap, new Date("2026-12-24T19:59:00Z"))).toBe(false);
    expect(isOrderLate(asap, new Date("2026-12-24T20:00:00Z"))).toBe(true);
    const nextDay = new Date("2026-12-25T08:00:00Z");
    expect(isOrderLate({ ...base, status: "delivery_failed" }, nextDay)).toBe(true);
    expect(isOrderLate({ ...base, status: "shipped" }, nextDay)).toBe(false);
    expect(isOrderLate({ ...base, is_pickup: true, status: "ready_for_dispatch" }, nextDay)).toBe(false);
    expect(isOrderLate({ ...base, promised_from: null, promised_to: null, delivery_time_choice: null }, nextDay)).toBe(false);
  });

  it("the Late list and the late badge agree on every order", () => {
    const statuses = ["pending", "phone_verified", "preparing", "ready_for_dispatch", "shipped", "delivery_failed", "delivered", "cancelled"];
    const schedules = [
      base,
      { ...base, delivery_slot_start: null, delivery_slot_end: null },
      { ...base, delivery_time_choice: "asap", promised_from: "2026-12-23", delivery_slot_start: null, delivery_slot_end: null },
      { ...base, promised_from: "2026-12-25", promised_to: "2026-12-25" },
      { ...base, delivery_time_choice: null, promised_from: null, promised_to: null, delivery_slot_start: null, delivery_slot_end: null },
    ];
    // Before the hours, at their start, the evening, and the next morning (Baku 13:59, 14:00, 23:00, 09:00).
    const moments = ["2026-12-24T09:59:00Z", "2026-12-24T10:00:00Z", "2026-12-24T19:00:00Z", "2026-12-25T05:00:00Z"].map((s) => new Date(s));
    let lateSeen = 0;
    for (const now of moments) {
      const [late] = orderDueFilter("late", now);
      if (late.kind !== "or") throw new Error("the late list is one or(...) filter");
      for (const schedule of schedules) for (const status of statuses) for (const is_pickup of [false, true]) {
        const order = { ...schedule, status, is_pickup };
        const badge = isOrderLate(order, now);
        lateSeen += Number(badge);
        expect(matches(order, late.filter), JSON.stringify({ order, now })).toBe(badge);
      }
    }
    expect(lateSeen).toBeGreaterThan(0);
  });
});
