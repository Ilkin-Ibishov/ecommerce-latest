// @vitest-environment jsdom
import React from "react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, cleanup } from "@testing-library/react";

const sentryMocks = vi.hoisted(() => ({
  init: vi.fn(),
  captureException: vi.fn(),
  setUser: vi.fn(),
  addBreadcrumb: vi.fn(),
  browserTracingIntegration: vi.fn(() => ({ name: "BrowserTracing" })),
  replayIntegration: vi.fn(() => ({ name: "Replay" })),
}));

vi.mock("@sentry/react", () => sentryMocks);

vi.mock("@/lib/store-context", () => ({
  getStoreId: () => "store-test-1",
}));

vi.mock("@/lib/supabase/client", () => ({
  createClient: () => ({
    auth: {
      getSession: vi.fn().mockResolvedValue({ data: { session: null } }),
      signOut: vi.fn().mockResolvedValue({}),
    },
  }),
}));

import {
  isChunkLoadError,
  tryChunkReloadOnce,
  reportReactError,
  isReactErrorHandled,
  markReactErrorHandled,
  resetChunkReloadStateForTests,
  setSentryUser,
  initSentry,
} from "@/lib/sentry";
import { AppErrorBoundary } from "@/components/AppErrorBoundary";
import { apiRequestJson, ApiError } from "@/lib/api-client";
import { initPostHog, resetPostHogForTests } from "@/lib/posthog";
import { scheduleDeferredTelemetry, TELEMETRY_LOAD_DELAY_MS } from "@/lib/deferred-telemetry";

describe("sentry client helpers & AppErrorBoundary", () => {
  const originalLocation = window.location;
  let reloadMock: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    vi.clearAllMocks();
    window.sessionStorage.clear();
    resetChunkReloadStateForTests();
    resetPostHogForTests();
    reloadMock = vi.fn();
    Object.defineProperty(window, "location", {
      configurable: true,
      value: { pathname: "/az/products", reload: reloadMock },
    });
  });

  afterEach(() => {
    cleanup();
    resetPostHogForTests();
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    Object.defineProperty(window, "location", {
      configurable: true,
      value: originalLocation,
    });
  });

  it("detects stale deployment dynamic-import / chunk load errors", () => {
    expect(isChunkLoadError(new TypeError("Failed to fetch dynamically imported module: /assets/Foo.js"))).toBe(true);
    expect(isChunkLoadError(new Error("Importing a module script failed."))).toBe(true);
    expect(isChunkLoadError(new Error("Network timeout"))).toBe(false);
  });

  it("suppresses duplicate reload within the same page turn and enforces session cooldown across loads", () => {
    expect(tryChunkReloadOnce()).toBe(true);
    expect(reloadMock).toHaveBeenCalledTimes(1);
    // Same JS execution (e.g. vite:preloadError followed by rejected Suspense import) still returns true without double reload
    expect(tryChunkReloadOnce()).toBe(true);
    expect(reloadMock).toHaveBeenCalledTimes(1);

    // Simulated new page load within cooldown sees prior sessionStorage timestamp and returns false
    resetChunkReloadStateForTests();
    expect(tryChunkReloadOnce()).toBe(false);
  });

  it("queues early React errors, scrubs PII/request fields in beforeSend, and dedupes handled errors", async () => {
    const earlyErr = new Error("early render crash +994501234567");
    setSentryUser("user-uuid-1");
    reportReactError(earlyErr);
    expect(isReactErrorHandled(earlyErr)).toBe(true);

    vi.stubEnv("VITE_SENTRY_DSN", "https://public@example.ingest.sentry.io/1");
    await initSentry();

    expect(sentryMocks.init).toHaveBeenCalledTimes(1);
    expect(sentryMocks.replayIntegration).toHaveBeenCalledWith({
      maskAllText: true,
      blockAllMedia: true,
      maskAllInputs: true,
    });
    expect(sentryMocks.setUser).toHaveBeenCalledWith({ id: "user-uuid-1" });
    expect(sentryMocks.captureException).toHaveBeenCalledWith(earlyErr);

    const initArg = sentryMocks.init.mock.calls[0][0] as {
      replaysSessionSampleRate: number;
      replaysOnErrorSampleRate: number;
      beforeSend: (ev: Record<string, unknown>) => Record<string, unknown>;
    };
    expect(initArg.replaysSessionSampleRate).toBe(0);
    expect(initArg.replaysOnErrorSampleRate).toBe(1);
    const sanitized = initArg.beforeSend({
      tags: { existing: "1" },
      exception: { values: [{ value: "Failed for user@example.com" }] },
      request: {
        cookies: "secret=1",
        headers: { authorization: "Bearer tok" },
        data: { password: "pw" },
        query_string: "token=abc",
        url: "https://shop.example/az/products?token=abc",
      },
      user: { id: "user-uuid-1", email: "user@example.com" },
    });
    expect(sanitized.tags).toEqual({ existing: "1", store_id: "store-test-1", route: "/az/products" });
    const reqObj = sanitized.request as Record<string, unknown>;
    expect(reqObj).toEqual({ url: "https://shop.example/az/products" });
    expect(((sanitized.exception as { values: Array<{ value: string }> }).values[0]).value).toBe(
      "Failed for [REDACTED_EMAIL]",
    );
    expect(sanitized.user).toEqual({ id: "user-uuid-1" });
  });

  it("AppErrorBoundary suppresses chunk error via reload, renders localized alert, and resets on resetKey change", () => {
    const consoleSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const chunkErr = new TypeError("Failed to fetch dynamically imported module: /assets/Page.js");

    function ThrowChunk(): React.ReactNode {
      throw chunkErr;
    }

    render(React.createElement(AppErrorBoundary, { children: React.createElement(ThrowChunk) }));
    expect(reloadMock).toHaveBeenCalledTimes(1);
    expect(isReactErrorHandled(chunkErr)).toBe(true);
    expect(sentryMocks.captureException).not.toHaveBeenCalled();

    cleanup();
    resetChunkReloadStateForTests();
    window.sessionStorage.clear();

    let shouldThrow = true;
    function ConditionalCrash(): React.ReactNode {
      if (shouldThrow) throw new Error("unexpected runtime error");
      return React.createElement("div", null, "Recovered");
    }

    const { rerender } = render(
      React.createElement(AppErrorBoundary, { title: "Crash", description: "Try again", retryLabel: "Reload", resetKey: "/az/a", children: React.createElement(ConditionalCrash) }),
    );
    expect(screen.getByRole("alert")).toBeTruthy();
    expect(sentryMocks.captureException).toHaveBeenCalledTimes(1);

    shouldThrow = false;
    rerender(
      React.createElement(AppErrorBoundary, { title: "Crash", description: "Try again", retryLabel: "Reload", resetKey: "/az/b", children: React.createElement(ConditionalCrash) }),
    );
    expect(screen.getByText("Recovered")).toBeTruthy();

    markReactErrorHandled(new Error("marked"));
    consoleSpy.mockRestore();
  });

  it("records a Sentry breadcrumb and propagates x-request-id on 5xx apiRequestJson errors", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        new Response(JSON.stringify({ error: "Internal server error" }), {
          status: 500,
          headers: { "content-type": "application/json", "x-request-id": "req-abc-123" },
        }),
      ),
    );

    let caught: unknown;
    try {
      await apiRequestJson("http://localhost:5000/api/orders?secret=1");
    } catch (err) {
      caught = err;
    }

    expect(caught).toBeInstanceOf(ApiError);
    expect((caught as ApiError).requestId).toBe("req-abc-123");
    expect(sentryMocks.addBreadcrumb).toHaveBeenCalledWith(
      expect.objectContaining({
        category: "http.api",
        message: "API 500",
        level: "error",
        data: {
          url: "http://localhost:5000/api/orders",
          status: 500,
          request_id: "req-abc-123",
        },
      }),
    );
  });

  it("bridges Sentry beforeSend and 5xx API responses with PostHog without leaking PII or chunk-reload noise", async () => {
    const phCapture = vi.fn();
    vi.stubEnv("VITE_POSTHOG_KEY", "phc_bridge_test");
    vi.stubEnv("VITE_SENTRY_DSN", "https://public@example.ingest.sentry.io/1");
    await initPostHog(async () => ({
      default: {
        init: vi.fn(),
        capture: phCapture,
        identify: vi.fn(),
        reset: vi.fn(),
        register: vi.fn(),
        unregister: vi.fn(),
        getFeatureFlag: vi.fn(),
        get_distinct_id: () => "ph-user-42",
        get_session_replay_url: () => "https://eu.posthog.com/project/1/replay/r-99?t=15",
      },
    }));
    await initSentry();

    const initArg = sentryMocks.init.mock.calls.at(-1)?.[0] as {
      beforeSend: (ev: Record<string, unknown>) => Record<string, unknown> | null;
    };

    const sanitized = initArg.beforeSend({
      event_id: "sentry-ev-777",
      tags: {},
      exception: { values: [{ type: "TypeError", value: "Crash for +994501234567 and a@b.co" }] },
    });
    expect(sanitized).not.toBeNull();
    expect(sanitized?.tags).toMatchObject({
      store_id: "store-test-1",
      route: "/az/products",
      posthog_distinct_id: "ph-user-42",
      posthog_replay_url: "https://eu.posthog.com/project/1/replay/r-99?t=15",
    });
    expect((sanitized?.contexts as Record<string, unknown>)?.posthog).toEqual({
      distinct_id: "ph-user-42",
      replay_url: "https://eu.posthog.com/project/1/replay/r-99?t=15",
    });
    expect(phCapture).toHaveBeenCalledWith(
      "client_error",
      expect.objectContaining({
        sentry_event_id: "sentry-ev-777",
        error_name: "TypeError",
        route: "/az/products",
        store_id: "store-test-1",
      }),
    );
    expect(JSON.stringify(phCapture.mock.calls)).not.toContain("994501234567");
    expect(JSON.stringify(phCapture.mock.calls)).not.toContain("a@b.co");
    expect(JSON.stringify(phCapture.mock.calls)).not.toContain("Crash for");

    // Suppressed stale-chunk reload must NOT emit client_error to PostHog
    phCapture.mockClear();
    expect(tryChunkReloadOnce()).toBe(true);
    const dropped = initArg.beforeSend({
      event_id: "sentry-chunk-1",
      exception: { values: [{ type: "TypeError", value: "Failed to fetch dynamically imported module: /a.js" }] },
    });
    expect(dropped).toBeNull();
    expect(phCapture).not.toHaveBeenCalled();

    // 5xx API response emits PII-free api_5xx event with x-request-id
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        new Response(JSON.stringify({ error: "Internal server error" }), {
          status: 503,
          headers: { "content-type": "application/json", "x-request-id": "req-503-xyz" },
        }),
      ),
    );
    await expect(apiRequestJson("http://localhost:5000/api/orders?phone=+994501112233")).rejects.toBeInstanceOf(ApiError);
    expect(phCapture).toHaveBeenCalledWith(
      "api_5xx",
      expect.objectContaining({
        status: 503,
        route: "/api/orders",
        request_id: "req-503-xyz",
        store_id: "store-test-1",
      }),
    );
    expect(JSON.stringify(phCapture.mock.calls)).not.toContain("994501112233");
  });

  it("defers telemetry until window load + 3500ms or first post-load interaction", () => {
    vi.useFakeTimers();
    const readySpy = vi.spyOn(document, "readyState", "get");
    try {
      readySpy.mockReturnValue("loading");
      const startTimer = vi.fn();
      const cleanupTimer = scheduleDeferredTelemetry(startTimer);

      // Interaction before load completes must not trigger early telemetry
      window.dispatchEvent(new Event("pointerdown"));
      expect(startTimer).not.toHaveBeenCalled();

      window.dispatchEvent(new Event("load"));
      vi.advanceTimersByTime(TELEMETRY_LOAD_DELAY_MS - 1);
      expect(startTimer).not.toHaveBeenCalled();
      vi.advanceTimersByTime(1);
      expect(startTimer).toHaveBeenCalledTimes(1);
      cleanupTimer();

      // Post-load interaction triggers immediately and cancels the 3500ms timer
      readySpy.mockReturnValue("complete");
      const startInteract = vi.fn();
      const cleanupInteract = scheduleDeferredTelemetry(startInteract);
      window.dispatchEvent(new Event("keydown"));
      expect(startInteract).toHaveBeenCalledTimes(1);
      vi.advanceTimersByTime(TELEMETRY_LOAD_DELAY_MS);
      expect(startInteract).toHaveBeenCalledTimes(1);
      cleanupInteract();
    } finally {
      readySpy.mockRestore();
      vi.useRealTimers();
    }
  });

  it("configures tunnel with credentials omit and keepalive false, and skips invalid DSNs (#760)", async () => {
    vi.stubEnv("VITE_SENTRY_DSN", "   ");
    await initSentry();
    expect(sentryMocks.init).not.toHaveBeenCalled();

    vi.stubEnv("VITE_SENTRY_DSN", "not-a-valid-dsn");
    await initSentry();
    expect(sentryMocks.init).not.toHaveBeenCalled();

    vi.stubEnv("VITE_SENTRY_DSN", "https://public@example.ingest.sentry.io/1");
    await initSentry();
    expect(sentryMocks.init).toHaveBeenCalledTimes(1);
    expect(sentryMocks.init).toHaveBeenCalledWith(
      expect.objectContaining({
        dsn: "https://public@example.ingest.sentry.io/1",
        tunnel: "/api/sentry-tunnel",
        transportOptions: {
          fetchOptions: {
            credentials: "omit",
            keepalive: false,
          },
        },
      }),
    );
  });
});
