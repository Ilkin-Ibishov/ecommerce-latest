import { describe, it, expect } from "vitest";
import {
  planDelivery,
  recordAttempt,
  shouldRetryEmail,
  createInitialState,
  isMandatoryType,
  MAX_EMAIL_RETRIES,
} from "../../src/lib/notifications/delivery";

describe("planDelivery (comprehensive)", () => {
  it("plans in-app only for non-multichannel and skips malformed/missing email with reason", () => {
    const nonMc = planDelivery({
      notificationId: "n1", notificationType: "general", storeId: "s1",
      ownerEmail: "test@example.com", preferences: [], isMultiChannel: false,
    });
    expect(nonMc.channels).toEqual(["in_app"]);
    expect(nonMc.skipEmailReason).toBeUndefined();

    const missing = planDelivery({
      notificationId: "n1", notificationType: "billing", storeId: "s1",
      ownerEmail: null, preferences: [], isMultiChannel: true,
    });
    expect(missing.channels).toEqual(["in_app"]);
    expect(missing.skipEmailReason).toBe("Owner email is missing");

    const malformed = planDelivery({
      notificationId: "n1", notificationType: "billing", storeId: "s1",
      ownerEmail: "bad-email", preferences: [], isMultiChannel: true,
    });
    expect(malformed.channels).toEqual(["in_app"]);
    expect(malformed.skipEmailReason).toContain("malformed");
  });

  it("respects suppression only on non-mandatory notification types", () => {
    const billing = planDelivery({
      notificationId: "n1", notificationType: "billing", storeId: "s1",
      ownerEmail: "owner@store.com", preferences: [{ notification_type: "billing", email_enabled: false }], isMultiChannel: true,
    });
    expect(billing.channels).toContain("email");

    const general = planDelivery({
      notificationId: "n1", notificationType: "general", storeId: "s1",
      ownerEmail: "owner@store.com", preferences: [{ notification_type: "general", email_enabled: false }], isMultiChannel: true,
    });
    expect(general.channels).toEqual(["in_app"]);
  });
});

describe("recordAttempt + shouldRetryEmail", () => {
  const basePlan = () => planDelivery({
    notificationId: "n1", notificationType: "billing", storeId: "s1",
    ownerEmail: "owner@store.com", preferences: [], isMultiChannel: true,
  });

  it("tracks email failures, enforces 60s min interval, stops at MAX_EMAIL_RETRIES, and preserves in_app", () => {
    let state = createInitialState(basePlan());
    state = recordAttempt(state, { channel: "in_app", outcome: "succeeded", attempted_at: "2024-01-01T10:00:00Z" });
    state = recordAttempt(state, { channel: "email", outcome: "failed", attempted_at: "2024-01-01T10:00:00Z", error: "SMTP timeout" });
    expect(state.inAppDelivered).toBe(true);
    expect(state.emailDelivered).toBe(false);
    expect(state.emailRetryCount).toBe(1);

    expect(shouldRetryEmail({ state, now: "2024-01-01T10:00:30Z" })).toMatchObject({ shouldRetry: false });
    expect(shouldRetryEmail({ state, now: "2024-01-01T10:01:01Z" }).shouldRetry).toBe(true);

    for (let i = 1; i <= MAX_EMAIL_RETRIES; i++) {
      state = recordAttempt(state, {
        channel: "email", outcome: "failed",
        attempted_at: new Date(Date.parse("2024-01-01T10:00:00Z") + i * 120_000).toISOString(),
      });
    }
    expect(shouldRetryEmail({ state, now: "2024-01-01T10:20:00Z" }).shouldRetry).toBe(false);
  });

  it("does not retry once email has succeeded", () => {
    let state = createInitialState(basePlan());
    state = recordAttempt(state, { channel: "email", outcome: "succeeded", attempted_at: "2024-01-01T10:00:00Z" });
    expect(shouldRetryEmail({ state, now: "2024-01-01T10:02:00Z" })).toEqual({
      shouldRetry: false,
      reason: "Email already delivered",
    });
  });
});

describe("isMandatoryType", () => {
  it("identifies billing and suspension as mandatory and others as optional", () => {
    expect(isMandatoryType("billing")).toBe(true);
    expect(isMandatoryType("suspension")).toBe(true);
    expect(isMandatoryType("general")).toBe(false);
    expect(isMandatoryType("platform_update")).toBe(false);
  });
});
