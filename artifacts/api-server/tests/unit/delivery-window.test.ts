import { describe, it, expect } from "vitest";
import { bakuTodayIso, isDeliveryWindowOk } from "../../src/lib/delivery-time";

describe("delivery window validation (#614)", () => {
  const now = new Date("2026-12-23T21:00:00Z"); // 2026-12-24 01:00 Asia/Baku

  it("computes today using Asia/Baku, not UTC", () => {
    expect(bakuTodayIso(now)).toBe("2026-12-24");
  });

  it("accepts today or future day with valid or omitted hours", () => {
    expect(isDeliveryWindowOk({ date: "2026-12-24" }, now)).toBe(true);
    expect(isDeliveryWindowOk({ date: "2026-12-24", start: "10:00", end: "14:00" }, now)).toBe(true);
    expect(isDeliveryWindowOk({ date: "2026-12-25", start: null, end: null }, now)).toBe(true);
  });

  it("refuses past day in Asia/Baku, half range, or start >= end", () => {
    expect(isDeliveryWindowOk({ date: "2026-12-23" }, now)).toBe(false);
    expect(isDeliveryWindowOk({ date: "2026-12-24", start: "14:00", end: null }, now)).toBe(false);
    expect(isDeliveryWindowOk({ date: "2026-12-24", start: "14:00", end: "14:00" }, now)).toBe(false);
    expect(isDeliveryWindowOk({ date: "2026-12-24", start: "18:00", end: "14:00" }, now)).toBe(false);
    expect(isDeliveryWindowOk({ date: "2026-02-31" }, now)).toBe(false);
  });
});
