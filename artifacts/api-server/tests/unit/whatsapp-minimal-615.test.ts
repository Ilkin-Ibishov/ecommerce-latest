import { describe, it, expect, vi, beforeEach } from "vitest";

const mocks = vi.hoisted(() => ({
  insertSpy: vi.fn(),
  sendStatusSpy: vi.fn(async () => ({ ok: true })),
  sendOwnerSpy: vi.fn(async () => ({ ok: true })),
}));

vi.mock("../../src/lib/supabase", () => ({
  getAdminSupabase: () => ({
    from: () => ({
      insert: (row: unknown) => {
        mocks.insertSpy(row);
        return { select: () => ({ single: async () => ({ data: { id: "n1" }, error: null }) }) };
      },
      update: () => ({ eq: async () => ({ error: null }) }),
      select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: null, error: null }) }) }),
    }),
  }),
}));

vi.mock("../../src/lib/whatsapp", () => ({
  sendWhatsAppStatusUpdate: mocks.sendStatusSpy,
  sendWhatsAppOwnerDeliveryFailed: mocks.sendOwnerSpy,
}));

import { isNotificationAllowed, queueNotification, retryExistingNotification } from "../../src/lib/notifications";
import { _resetDevOtpStore, requestOTP } from "../../src/lib/otp";

beforeEach(() => {
  vi.clearAllMocks();
  _resetDevOtpStore();
});

describe("#615 Part A: notification allow-list", () => {
  it("allows only shipped status_changed and owner_delivery_failed", () => {
    expect(isNotificationAllowed("status_changed", { status: "shipped" })).toBe(true);
    expect(isNotificationAllowed("owner_delivery_failed", { order_id: "o1" })).toBe(true);
    expect(isNotificationAllowed("order_confirmed", { order_id: "o1" })).toBe(false);
    expect(isNotificationAllowed("delivery_fee_set", { order_id: "o1" })).toBe(false);
    for (const s of ["pending", "phone_verified", "preparing", "ready_for_dispatch", "delivered", "refused_at_delivery", "cancelled"]) {
      expect(isNotificationAllowed("status_changed", { status: s })).toBe(false);
    }
  });

  it("writes no row and sends nothing for blocked types", async () => {
    await queueNotification({ storeId: "s1", type: "order_confirmed" as never, recipient: "+994501112233", payload: { order_id: "o1" } });
    await queueNotification({ storeId: "s1", type: "delivery_fee_set" as never, recipient: "+994501112233", payload: { order_id: "o1" } });
    await queueNotification({ storeId: "s1", type: "status_changed", recipient: "+994501112233", payload: { order_id: "o1", status: "phone_verified" } });
    expect(mocks.insertSpy).not.toHaveBeenCalled();
    expect(mocks.sendStatusSpy).not.toHaveBeenCalled();
  });

  it("sends shipped status_changed", async () => {
    await queueNotification({ storeId: "s1", type: "status_changed", recipient: "+994501112233", payload: { order_id: "o1", status: "shipped" } });
    expect(mocks.insertSpy).toHaveBeenCalledOnce();
    expect(mocks.sendStatusSpy).toHaveBeenCalledOnce();
  });

  it("blocks retryExistingNotification for legacy order_confirmed", async () => {
    const res = await retryExistingNotification({} as never, {
      id: "n-old",
      store_id: "s1",
      type: "order_confirmed",
      recipient: "+994501112233",
      payload: { order_id: "o1" },
      attempts: 1,
    });
    expect(res).toEqual({ ok: false, status: "failed", error: "notification_disabled" });
    expect(mocks.sendStatusSpy).not.toHaveBeenCalled();
  });
});

describe("#615 Part C: OTP cooldown and 5/day limit", () => {
  it("refuses a second code within 60 seconds with retryAfterSeconds", async () => {
    const first = await requestOTP("store-1", "+994501234567");
    expect(first.allowed).toBe(true);
    const second = await requestOTP("store-1", "+994501234567");
    expect(second.allowed).toBe(false);
    expect(second.reason).toBe("cooldown");
    expect(second.retryAfterSeconds).toBeGreaterThan(0);
    expect(second.retryAfterSeconds).toBeLessThanOrEqual(60);
  });

  it("refuses the 6th code in a day", async () => {
    vi.useFakeTimers();
    try {
      const base = new Date("2026-12-23T08:00:00Z").getTime();
      for (let i = 0; i < 5; i++) {
        // Space sends 2 hours apart so the hourly cap does not trigger before the daily cap.
        vi.setSystemTime(base + i * 2 * 60 * 60 * 1000);
        const r = await requestOTP("store-1", "+994509998877");
        expect(r.allowed).toBe(true);
      }
      vi.setSystemTime(base + 10 * 60 * 60 * 1000);
      const sixth = await requestOTP("store-1", "+994509998877");
      expect(sixth.allowed).toBe(false);
      expect(sixth.reason).toBe("rate_limit_day");
    } finally {
      vi.useRealTimers();
    }
  });
});
