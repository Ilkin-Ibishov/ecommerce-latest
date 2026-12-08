import { describe, it, expect } from "vitest";
import { trialDays, trialEndsAt, trialInfo, DEFAULT_TRIAL_DAYS } from "../../../api-server/src/lib/trial";

describe("seller trial helpers", () => {
  it("defaults to 14 days and rejects bad env values", () => {
    expect(trialDays(undefined)).toBe(DEFAULT_TRIAL_DAYS);
    expect(trialDays("")).toBe(14);
    expect(trialDays("30")).toBe(30);
    expect(trialDays("0")).toBe(0);
    expect(trialDays("-1")).toBe(14);
    expect(trialDays("400")).toBe(14);
    expect(trialDays("abc")).toBe(14);
    expect(trialDays("1.5")).toBe(14);
  });

  it("adds whole days to the signup time", () => {
    const now = new Date("2026-12-08T10:00:00Z");
    expect(trialEndsAt(now, 14).toISOString()).toBe("2026-12-22T10:00:00.000Z");
  });

  it("reports none, active and expired states", () => {
    const now = new Date("2026-12-08T10:00:00Z");
    expect(trialInfo({ trial_ends_at: null, trial_expired_at: null }, now).state).toBe("none");
    const active = trialInfo({ trial_ends_at: "2026-12-10T09:00:00Z", trial_expired_at: null }, now);
    expect(active).toMatchObject({ state: "active", days_left: 2 });
    const expired = trialInfo({ trial_ends_at: "2026-12-08T10:00:00Z", trial_expired_at: "2026-12-08T11:00:00Z" }, now);
    expect(expired).toMatchObject({ state: "expired", days_left: 0 });
  });
});
