import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { renderLanding, type PlatformConfig } from "@/lib/landing/render-landing";
import {
  captureEvent,
  capturePageview,
  getFeatureFlag,
  identifyPostHogUser,
  initPostHog,
  resetPostHogForTests,
  resetPostHogUser,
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
  };
}

describe("frontend PostHog wrapper", () => {
  beforeEach(() => {
    resetPostHogForTests();
    vi.unstubAllEnvs();
  });

  afterEach(() => {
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

  it("initializes with EU Cloud default, visible inputs (except password), and flushes queued events", async () => {
    vi.stubEnv("VITE_POSTHOG_KEY", "phc_test_key");
    vi.stubEnv("VITE_POSTHOG_HOST", "");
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
        api_host: "https://eu.i.posthog.com",
        person_profiles: "identified_only",
        capture_pageview: false,
        capture_pageleave: true,
        disable_session_recording: false,
        session_recording: expect.objectContaining({
          maskAllInputs: false,
          maskInputOptions: { password: true },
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

    const withKey = renderLanding("az", { ...baseCfg, posthogKey: "phc_landing_test" });
    expect(withKey).toContain("posthog.init");
    expect(withKey).toContain("phc_landing_test");
    expect(withKey).toContain("https://eu-assets.i.posthog.com/static/array.js");
  });
});
