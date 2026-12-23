import { describe, expect, it } from "vitest";
import { pendingOrderAgeDays } from "./pending-order-age";

describe("pendingOrderAgeDays", () => {
  it("returns 0 for an order placed today in Asia/Baku", () => {
    const now = new Date("2026-12-23T14:00:00+04:00");
    expect(pendingOrderAgeDays("2026-12-23T08:30:00+04:00", now)).toBe(0);
    expect(pendingOrderAgeDays("2026-12-23T00:00:00+04:00", now)).toBe(0);
  });

  it("counts calendar days in Asia/Baku (e.g. 19.12 seen on 23.12 is 4 days)", () => {
    const now = new Date("2026-12-23T12:00:00+04:00");
    expect(pendingOrderAgeDays("2026-12-22T12:00:00+04:00", now)).toBe(1);
    expect(pendingOrderAgeDays("2026-12-19T23:00:00+04:00", now)).toBe(4);
    expect(pendingOrderAgeDays("2026-12-13T09:15:00+04:00", now)).toBe(10);
  });

  it("flips from 0 to 1 across Baku midnight (23:50 -> 00:10)", () => {
    const placed = "2026-12-22T19:50:00Z"; // 2026-12-22 23:50 Asia/Baku
    const beforeMidnight = new Date("2026-12-22T19:59:59Z"); // 23:59:59 Asia/Baku
    const afterMidnight = new Date("2026-12-22T20:10:00Z"); // 2026-12-23 00:10 Asia/Baku

    expect(pendingOrderAgeDays(placed, beforeMidnight)).toBe(0);
    expect(pendingOrderAgeDays(placed, afterMidnight)).toBe(1);
  });

  it("uses Asia/Baku calendar day regardless of UTC or other input offsets", () => {
    // 2026-12-22T21:00:00Z is already 2026-12-23 01:00 in Baku, even though UTC is still Dec 22.
    const placedUtc = "2026-12-22T21:00:00Z";
    const placedNy = "2026-12-22T16:00:00-05:00";
    const placedTokyo = "2026-12-23T06:00:00+09:00";
    const now = new Date("2026-12-23T10:00:00Z"); // 14:00 Asia/Baku on Dec 23

    expect(pendingOrderAgeDays(placedUtc, now)).toBe(0);
    expect(pendingOrderAgeDays(placedNy, now)).toBe(0);
    expect(pendingOrderAgeDays(placedTokyo, now)).toBe(0);
  });

  it("clamps future timestamps (minor clock skew) to 0", () => {
    const now = new Date("2026-12-23T10:00:00+04:00");
    expect(pendingOrderAgeDays("2026-12-23T10:05:00+04:00", now)).toBe(0);
  });

  it("returns null for missing or invalid dates", () => {
    const now = new Date("2026-12-23T10:00:00+04:00");
    expect(pendingOrderAgeDays(null, now)).toBeNull();
    expect(pendingOrderAgeDays(undefined, now)).toBeNull();
    expect(pendingOrderAgeDays("", now)).toBeNull();
    expect(pendingOrderAgeDays("not-a-date", now)).toBeNull();
  });
});
