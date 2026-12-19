import { describe, it, expect } from "vitest";
import { bakuDayEnd, bakuDayStart } from "../../src/lib/baku-day";

describe("Baku day bounds of a date filter (#477)", () => {
  const inDay = (iso: string, from: string, to: string) =>
    Date.parse(iso) >= Date.parse(bakuDayStart(from)) && Date.parse(iso) <= Date.parse(bakuDayEnd(to));

  it("one day picked as both ends holds that whole shop day and nothing else", () => {
    const day = "2026-12-17";
    expect(inDay("2026-12-17T08:36:00Z", day, day)).toBe(true); // sale #33, 12:36 in Baku
    expect(inDay("2026-12-16T20:00:00Z", day, day)).toBe(true); // 00:00 in Baku
    expect(inDay("2026-12-17T19:59:59.999Z", day, day)).toBe(true); // 23:59:59 in Baku
    expect(inDay("2026-12-16T19:59:59.999Z", day, day)).toBe(false);
    expect(inDay("2026-12-17T20:00:00Z", day, day)).toBe(false);
  });

  it("leaves a full timestamp alone", () => {
    expect(bakuDayStart("2026-12-17T08:00:00Z")).toBe("2026-12-17T08:00:00Z");
    expect(bakuDayEnd("2026-12-17T08:00:00Z")).toBe("2026-12-17T08:00:00Z");
  });
});
