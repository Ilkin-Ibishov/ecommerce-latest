// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, renderHook, act, cleanup } from "@testing-library/react";
import { Router, Route } from "wouter";
import { memoryLocation } from "wouter/memory-location";
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { renderLanding, type PlatformConfig } from "@/lib/landing/render-landing";
import { useCounterSale } from "@/components/admin/counter/useCounterSale";
import { PostHogPageview } from "@/components/PostHogPageview";
import { I18nProvider } from "@/lib/i18n/context";
import React from "react";
import {
  captureEvent,
  capturePageview,
  getFeatureFlag,
  getPostHogSentryContext,
  identifyPostHogUser,
  initPostHog,
  resetPostHogForTests,
  resetPostHogUser,
  resolvePostHogBrowserHost,
  resolveSurface,
  syncPostHogStore,
} from "@/lib/posthog";

function makeFakePostHog() {
  return {
    init: vi.fn(),
    capture: vi.fn(),
    identify: vi.fn(),
    reset: vi.fn(),
    register: vi.fn(),
    unregister: vi.fn(),
    getFeatureFlag: vi.fn().mockReturnValue(true),
    get_distinct_id: vi.fn().mockReturnValue("ph-distinct-1"),
    get_session_replay_url: vi.fn().mockReturnValue("https://eu.posthog.com/project/1/replay/sess-1?t=42"),
  };
}

describe("frontend PostHog wrapper", () => {
  beforeEach(() => {
    resetPostHogForTests();
    vi.unstubAllEnvs();
  });

  afterEach(() => {
    cleanup();
    resetPostHogForTests();
    vi.unstubAllEnvs();
  });

  it("classifies platform, admin, landing, and storefront surfaces", () => {
    expect(resolveSurface("/platform")).toBe("platform");
    expect(resolveSurface("/platform/stores/1")).toBe("platform");
    expect(resolveSurface("/admin")).toBe("admin");
    expect(resolveSurface("/admin/orders")).toBe("admin");
    expect(resolveSurface("/landing/")).toBe("landing");
    expect(resolveSurface("/az/products/shoe")).toBe("storefront");
  });

  it("is a complete no-op when VITE_POSTHOG_KEY is unset", async () => {
    vi.stubEnv("VITE_POSTHOG_KEY", "");
    const loader = vi.fn();
    await initPostHog(loader);
    capturePageview("/az/products");
    captureEvent("product_viewed", { product_id: "p1" });
    identifyPostHogUser("user-1");
    resetPostHogUser();

    expect(loader).not.toHaveBeenCalled();
    expect(getFeatureFlag("new_checkout")).toBeUndefined();
  });

  it("defaults browser ingest to /ingest with capture_exceptions off and strict admin/platform replay masking", async () => {
    expect(resolvePostHogBrowserHost("")).toBe("/ingest");
    expect(resolvePostHogBrowserHost("https://eu.i.posthog.com/")).toBe("/ingest");
    expect(resolvePostHogBrowserHost("https://eu.i.posthog.com", "1")).toBe("https://eu.i.posthog.com");
    expect(resolvePostHogBrowserHost("https://analytics.custom.test/ph/")).toBe("https://analytics.custom.test/ph");

    vi.stubEnv("VITE_POSTHOG_KEY", "phc_test_key");
    vi.stubEnv("VITE_POSTHOG_HOST", "https://eu.i.posthog.com");
    const fake = makeFakePostHog();
    const loader = vi.fn().mockResolvedValue({ default: fake });

    syncPostHogStore("11111111-1111-1111-1111-111111111111");
    identifyPostHogUser("user-uuid-1", { role: "admin" });
    captureEvent("cart_item_added", { product_id: "p1", quantity: 2 });

    await initPostHog(loader);

    expect(loader).toHaveBeenCalledTimes(1);
    expect(fake.init).toHaveBeenCalledWith(
      "phc_test_key",
      expect.objectContaining({
        api_host: "/ingest",
        ui_host: "https://eu.posthog.com",
        capture_exceptions: false,
        person_profiles: "identified_only",
        capture_pageview: false,
        capture_pageleave: true,
        disable_surveys: true,
        disable_session_recording: false,
        session_recording: expect.objectContaining({
          maskAllInputs: true,
          maskTextSelector: '[data-ph-surface="admin"] *, [data-ph-surface="platform"] *',
          recordCrossOriginIframes: false,
        }),
      }),
    );
    expect(fake.identify).toHaveBeenCalledWith(
      "user-uuid-1",
      expect.objectContaining({ role: "admin", store_id: "11111111-1111-1111-1111-111111111111" }),
    );
    expect(fake.capture).toHaveBeenCalledWith(
      "cart_item_added",
      expect.objectContaining({
        product_id: "p1",
        quantity: 2,
        store_id: "11111111-1111-1111-1111-111111111111",
      }),
    );
    expect(getFeatureFlag("flag_a")).toBe(true);
    expect(getPostHogSentryContext()).toEqual({
      distinctId: "ph-distinct-1",
      replayUrl: "https://eu.posthog.com/project/1/replay/sess-1?t=42",
    });
    expect(fake.get_session_replay_url).toHaveBeenCalledWith({ withTimestamp: true });

    capturePageview("/admin/counter");
    expect(document.documentElement.dataset.phSurface).toBe("admin");
    capturePageview("/az/products");
    expect(document.documentElement.dataset.phSurface).toBe("storefront");
  });

  it("omits store_id on platform surface and resets cleanly on sign-out", async () => {
    vi.stubEnv("VITE_POSTHOG_KEY", "phc_test_key");
    const fake = makeFakePostHog();
    await initPostHog(async () => ({ default: fake }));

    capturePageview("/platform/stores");
    expect(fake.capture).toHaveBeenLastCalledWith(
      "$pageview",
      expect.objectContaining({ surface: "platform" }),
    );
    const lastProps = fake.capture.mock.calls.at(-1)?.[1] as Record<string, unknown>;
    expect(lastProps.store_id).toBeUndefined();

    resetPostHogUser();
    expect(fake.reset).toHaveBeenCalledTimes(1);
  });

  it("routes browser traffic via /ingest/* in wrangler.jsonc and keeps CSP free of external PostHog hosts", () => {
    const root = resolve(dirname(fileURLToPath(import.meta.url)), "../../../..");
    const headers = readFileSync(resolve(root, "artifacts/store/public/_headers"), "utf8");
    const worker = readFileSync(resolve(root, "cloudflare/worker.ts"), "utf8");
    const wrangler = readFileSync(resolve(root, "wrangler.jsonc"), "utf8");
    expect(wrangler).toContain('"/ingest/*"');
    for (const content of [headers, worker]) {
      expect(content).not.toContain("https://eu.i.posthog.com");
      expect(content).not.toContain("https://eu-assets.i.posthog.com");
    }
  });

  it("injects PostHog snippet into static landing only when posthogKey is configured", () => {
    const baseCfg: PlatformConfig = {
      brand: "Satio",
      domain: "satio.website",
      signupPath: "#start",
      signupOpen: true,
      apiBase: "https://api.example.com/api",
      trialDays: 14,
      currency: "AZN",
      plans: [{ id: "starter", price: 19, points: 1, products: 100, staff: 2 }],
    };
    const withoutKey = renderLanding("az", baseCfg);
    expect(withoutKey).not.toContain("posthog.init");

    const withKey = renderLanding("az", { ...baseCfg, posthogKey: "phc_landing_test", posthogHost: "https://eu.i.posthog.com" });
    expect(withKey).toContain("posthog.init");
    expect(withKey).toContain("phc_landing_test");
    expect(withKey).toContain("/ingest/static/array.js");
    expect(withKey).toContain('"capture_exceptions":false');
    expect(withKey).toContain('"maskAllInputs":true');
    expect(withKey).toContain('"ui_host":"https://eu.posthog.com"');
  });

  it("emits admin_counter_sale_completed when useCounterSale posts a till sale", async () => {
    vi.stubEnv("VITE_POSTHOG_KEY", "phc_counter_test");
    const fake = makeFakePostHog();
    await initPostHog(async () => ({ default: fake }));

    const fetchSpy = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ id: "sale-uuid-1", sale_number: 101, total_amount: 25, status: "posted" }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      }),
    );
    vi.stubGlobal("fetch", fetchSpy);

    const wrapper = ({ children }: { children: React.ReactNode }) =>
      React.createElement(I18nProvider, { locale: "az", children });
    const { result } = renderHook(
      () =>
        useCounterSale({
          lines: [{ key: "v1", variant_id: "v1", title: "Gül", options: "", quantity: 2, unit_price: 12.5, list_price: 12.5, on_hand: 10, available: 10, reserved_quantity: 0, reservations: [] }],
          displayedTotal: 25,
          legs: [{ method: "cash", amount: 25 }],
          customerId: null,
          discount: "0",
          tenderedAmount: "30",
          onPosted: vi.fn(),
          onWithdrawn: vi.fn(),
        }),
      { wrapper },
    );

    await act(async () => {
      await result.current.complete();
    });

    expect(fake.capture).toHaveBeenCalledWith(
      "admin_counter_sale_completed",
      expect.objectContaining({
        status: "posted",
        payment_count: 1,
        line_count: 1,
      }),
    );
    vi.unstubAllGlobals();
  });

  it("omits replayUrl from getPostHogSentryContext when sessionRecordingStarted() is false", async () => {
    vi.stubEnv("VITE_POSTHOG_KEY", "phc_no_replay");
    const fake = {
      ...makeFakePostHog(),
      sessionRecordingStarted: vi.fn().mockReturnValue(false),
    };
    await initPostHog(async () => ({ default: fake }));

    expect(getPostHogSentryContext()).toEqual({ distinctId: "ph-distinct-1" });
    expect(fake.get_session_replay_url).not.toHaveBeenCalled();
  });

  it("sets data-ph-surface synchronously before MutationObserver microtask on SPA navigation to /admin", async () => {
    const maskSelector = '[data-ph-surface="admin"] *, [data-ph-surface="platform"] *';
    const { hook, navigate } = memoryLocation({ path: "/az/products" });
    render(
      React.createElement(Router, {
        hook,
        children: [
          React.createElement(PostHogPageview, { key: "ph" }),
          React.createElement(Route, { key: "sf", path: "/az/products" }, React.createElement("span", null, "Public shoe")),
          React.createElement(
            Route,
            { key: "adm", path: "/admin/orders" },
            React.createElement("span", { "data-testid": "secret" }, "Leyla +994501234567 Debt 150 AZN"),
          ),
        ],
      }),
    );
    expect(document.documentElement.dataset.phSurface).toBe("storefront");

    const observedMatches: boolean[] = [];
    const observer = new MutationObserver((records) => {
      for (const rec of records) {
        rec.addedNodes.forEach((node) => {
          const el = node.nodeType === Node.ELEMENT_NODE ? (node as Element) : node.parentElement;
          if (el?.textContent?.includes("Leyla")) {
            observedMatches.push(el.matches(maskSelector));
          }
        });
      }
    });
    observer.observe(document.body, { childList: true, subtree: true });

    await act(async () => {
      navigate("/admin/orders");
    });
    observer.disconnect();

    expect(observedMatches).toEqual([true]);
  });

  it("disables surveys everywhere, enables masked session recording on /admin routes, and respects VITE_POSTHOG_REPLAY=0", async () => {
    vi.stubEnv("VITE_POSTHOG_KEY", "phc_admin_key");
    const fake = makeFakePostHog();
    const originalLocation = window.location;
    Object.defineProperty(window, "location", {
      configurable: true,
      value: { pathname: "/admin/orders", origin: "https://shop.example" },
    });
    try {
      await initPostHog(async () => ({ default: fake }));
      expect(fake.init).toHaveBeenCalledWith(
        "phc_admin_key",
        expect.objectContaining({
          disable_surveys: true,
          disable_session_recording: false,
          session_recording: expect.objectContaining({
            maskTextSelector: '[data-ph-surface="admin"] *, [data-ph-surface="platform"] *',
          }),
        }),
      );

      resetPostHogForTests();
      vi.stubEnv("VITE_POSTHOG_REPLAY", "0");
      const fakeDisabled = makeFakePostHog();
      await initPostHog(async () => ({ default: fakeDisabled }));
      expect(fakeDisabled.init).toHaveBeenCalledWith(
        "phc_admin_key",
        expect.objectContaining({
          disable_surveys: true,
          disable_session_recording: true,
        }),
      );
    } finally {
      Object.defineProperty(window, "location", {
        configurable: true,
        value: originalLocation,
      });
    }
  });
});
