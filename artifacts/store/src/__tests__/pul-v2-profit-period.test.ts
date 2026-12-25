// Pul v2 Qazanc (docs/design-notes/pul-v2.md): which period a pick compares with, and the quick picks in Baku days.
import { describe, it, expect } from "vitest";
import { comparePeriod, pctChange, periodDays, quickPeriod } from "@/components/admin/money/profit-period";

describe("the period a pick is compared with", () => {
  it("takes the same days of last month for this month so far, and the whole month for a whole month", () => {
    expect(comparePeriod({ from: "2026-12-01", to: "2026-12-24" })).toEqual({ from: "2026-11-01", to: "2026-11-24" });
    expect(comparePeriod({ from: "2026-11-01", to: "2026-11-30" })).toEqual({ from: "2026-10-01", to: "2026-10-31" });
    expect(comparePeriod({ from: "2027-03-01", to: "2027-03-31" })).toEqual({ from: "2027-02-01", to: "2027-02-28" });
    expect(comparePeriod({ from: "2027-03-01", to: "2027-03-30" })).toEqual({ from: "2027-02-01", to: "2027-02-28" });
    expect(comparePeriod({ from: "2027-01-01", to: "2027-01-10" })).toEqual({ from: "2026-12-01", to: "2026-12-10" });
  });
  it("takes the same number of days just before any other period", () => {
    expect(comparePeriod({ from: "2026-12-18", to: "2026-12-24" })).toEqual({ from: "2026-12-11", to: "2026-12-17" });
    expect(comparePeriod({ from: "2026-12-24", to: "2026-12-24" })).toEqual({ from: "2026-12-23", to: "2026-12-23" });
    expect(comparePeriod({ from: "2026-11-15", to: "2026-12-14" })).toEqual({ from: "2026-10-16", to: "2026-11-14" });
    expect(periodDays({ from: "2026-11-15", to: "2026-12-14" })).toBe(30);
  });
});

describe("quick picks", () => {
  const now = new Date("2026-12-24T12:00:00Z"); // a Thursday in Baku
  it("counts in Baku days", () => {
    expect(quickPeriod("today", now)).toEqual({ from: "2026-12-24", to: "2026-12-24" });
    expect(quickPeriod("yesterday", now)).toEqual({ from: "2026-12-23", to: "2026-12-23" });
    expect(quickPeriod("days7", now)).toEqual({ from: "2026-12-18", to: "2026-12-24" });
    expect(quickPeriod("days30", now)).toEqual({ from: "2026-11-25", to: "2026-12-24" });
    expect(quickPeriod("month", now)).toEqual({ from: "2026-12-01", to: "2026-12-24" });
    expect(quickPeriod("lastMonth", now)).toEqual({ from: "2026-11-01", to: "2026-11-30" });
    expect(quickPeriod("lastWeek", now)).toEqual({ from: "2026-12-14", to: "2026-12-20" });
    expect(quickPeriod("months3", now)).toEqual({ from: "2026-10-01", to: "2026-12-24" });
    expect(quickPeriod("year", now)).toEqual({ from: "2026-01-01", to: "2026-12-24" });
    expect(quickPeriod("lastMonth", new Date("2027-01-10T08:00:00Z"))).toEqual({ from: "2026-12-01", to: "2026-12-31" });
  });
  it("gives no percent when there is nothing before", () => {
    expect(pctChange(112, 100)).toBe(12);
    expect(pctChange(-50, 100)).toBe(-150);
    expect(pctChange(10, 0)).toBeNull();
  });
});
