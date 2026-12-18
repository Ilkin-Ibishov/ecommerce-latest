import { describe, it, expect } from "vitest";
import {
  evaluateImpersonation,
  isSessionExpired,
  IMPERSONATION_MAX_DURATION_MS,
} from "../../src/lib/platform/impersonation";

describe("isSessionExpired & evaluateImpersonation boundaries", () => {
  it("enforces exact 60-minute expiry constant and 1ms boundary", () => {
    expect(IMPERSONATION_MAX_DURATION_MS).toBe(60 * 60 * 1000);
    const start = new Date("2024-06-01T10:00:00Z");
    expect(isSessionExpired(start, new Date(start.getTime() + IMPERSONATION_MAX_DURATION_MS - 1))).toBe(false);
    expect(isSessionExpired(start, new Date(start.getTime() + IMPERSONATION_MAX_DURATION_MS))).toBe(true);
  });

  it("returns 403 on all denied evaluateImpersonation reasons", () => {
    const base = {
      sessionActive: true,
      expired: false,
      ended: false,
      targetStoreId: "store-a",
      requestedStoreId: "store-a",
      isWrite: false,
    };
    expect(evaluateImpersonation(base)).toEqual({ allowed: true });
    expect(evaluateImpersonation({ ...base, isWrite: true })).toEqual({ allowed: false, httpStatus: 403, reason: "write_rejected" });
    expect(evaluateImpersonation({ ...base, requestedStoreId: "store-b" })).toEqual({ allowed: false, httpStatus: 403, reason: "wrong_store" });
    expect(evaluateImpersonation({ ...base, expired: true })).toEqual({ allowed: false, httpStatus: 403, reason: "session_expired" });
    expect(evaluateImpersonation({ ...base, ended: true })).toEqual({ allowed: false, httpStatus: 403, reason: "session_ended" });
  });
});
