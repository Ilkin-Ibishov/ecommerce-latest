import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import {
  captureServerEvent,
  flushPostHog,
  isServerFeatureEnabled,
  setPostHogServerClientForTests,
} from "../../src/lib/posthog";
import { reportRequestError } from "../../src/lib/observability";

describe("backend PostHog wrapper", () => {
  const originalKey = process.env.POSTHOG_API_KEY;

  beforeEach(() => {
    setPostHogServerClientForTests(null);
    delete process.env.POSTHOG_API_KEY;
  });

  afterEach(() => {
    setPostHogServerClientForTests(null);
    if (originalKey === undefined) delete process.env.POSTHOG_API_KEY;
    else process.env.POSTHOG_API_KEY = originalKey;
  });

  it("is a complete no-op when POSTHOG_API_KEY is unset", async () => {
    captureServerEvent({ distinctId: "u1", event: "order_created", storeId: "s1" });
    expect(await isServerFeatureEnabled("new_flag", "u1")).toBe(false);
    await expect(flushPostHog(100)).resolves.toBeUndefined();
  });

  it("captures events with store_id, evaluates flags, and flushes on shutdown", async () => {
    process.env.POSTHOG_API_KEY = "phc_server_test";
    const mock = {
      capture: vi.fn(),
      isFeatureEnabled: vi.fn().mockResolvedValue(true),
      shutdown: vi.fn().mockResolvedValue(undefined),
    };
    setPostHogServerClientForTests(mock, "phc_server_test");

    captureServerEvent({
      distinctId: "user-uuid-1",
      event: "order_created",
      storeId: "store-uuid-1",
      properties: { total_amount: 42.5, item_count: 3 },
    });

    expect(mock.capture).toHaveBeenCalledWith({
      distinctId: "user-uuid-1",
      event: "order_created",
      properties: { store_id: "store-uuid-1", total_amount: 42.5, item_count: 3 },
    });

    expect(await isServerFeatureEnabled("pilot_feature", "user-uuid-1")).toBe(true);
    await flushPostHog(1500);
    expect(mock.shutdown).toHaveBeenCalledWith(1500);
  });

  it("swallows transport errors so analytics never fails a request", async () => {
    process.env.POSTHOG_API_KEY = "phc_server_test";
    const mock = {
      capture: vi.fn(() => {
        throw new Error("network down");
      }),
      isFeatureEnabled: vi.fn().mockRejectedValue(new Error("timeout")),
      shutdown: vi.fn().mockRejectedValue(new Error("shutdown failed")),
    };
    setPostHogServerClientForTests(mock, "phc_server_test");

    expect(() => captureServerEvent({ distinctId: "u1", event: "order_created" })).not.toThrow();
    expect(await isServerFeatureEnabled("flag_x", "u1")).toBe(false);
    await expect(flushPostHog(500)).resolves.toBeUndefined();
  });

  it("bridges reportRequestError to PostHog as PII-free server_error with request_id and route", () => {
    process.env.POSTHOG_API_KEY = "phc_server_test";
    const mock = {
      capture: vi.fn(),
      isFeatureEnabled: vi.fn().mockResolvedValue(false),
      shutdown: vi.fn().mockResolvedValue(undefined),
    };
    setPostHogServerClientForTests(mock, "phc_server_test");

    const err = Object.assign(new Error("DB failed for +994501234567 user@example.com"), {
      code: "23505",
      status: 500,
    });
    const fakeReq = {
      id: "req-srv-900",
      method: "POST",
      baseUrl: "/api",
      route: { path: "/orders" },
      store: { id: "store-uuid-9", slug: "gul" },
      authUser: { id: "user-uuid-9" },
    };
    reportRequestError(fakeReq as never, err);

    expect(mock.capture).toHaveBeenCalledWith({
      distinctId: "user-uuid-9",
      event: "server_error",
      properties: {
        store_id: "store-uuid-9",
        request_id: "req-srv-900",
        route: "POST /api/orders",
        error_code: "23505",
        status_code: 500,
      },
    });
    const serialized = JSON.stringify(mock.capture.mock.calls);
    expect(serialized).not.toContain("994501234567");
    expect(serialized).not.toContain("user@example.com");
    expect(serialized).not.toContain("DB failed");
  });
});
