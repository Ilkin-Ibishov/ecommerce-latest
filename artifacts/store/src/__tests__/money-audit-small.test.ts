import { describe, it, expect } from "vitest";
import { debtDays, isOverLimit } from "@/components/admin/counter/till-customers";

// Pul audit 2026-12-24: B4 (debt over its limit) and the age of a debt in whole days.
describe("isOverLimit", () => {
  it("flags a balance above a positive limit", () => {
    expect(isOverLimit({ balance: 225, effective_limit: 100 })).toBe(true);
    expect(isOverLimit({ balance: 100, effective_limit: 100 })).toBe(false);
  });
  it("never flags a 0 limit, where every debt sale already waits for the owner", () => {
    expect(isOverLimit({ balance: 50, effective_limit: 0 })).toBe(false);
  });
});

describe("debtDays", () => {
  const now = Date.parse("2026-12-24T02:00:00+04:00");
  it("counts whole days since the debt started", () => {
    expect(debtDays("2026-12-16T10:28:00+04:00", now)).toBe(7);
    expect(debtDays("2026-12-24T01:00:00+04:00", now)).toBe(0);
  });
  it("gives null for no date or a bad one", () => {
    expect(debtDays(null, now)).toBeNull();
    expect(debtDays("not a date", now)).toBeNull();
  });
});
