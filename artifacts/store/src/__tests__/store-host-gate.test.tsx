// @vitest-environment jsdom
// Regression tests for #634: own shop domain must go through StoreHostGate.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import React from "react";
import { render, screen, waitFor, cleanup } from "@testing-library/react";

const mocks = vi.hoisted(() => ({
  apiFetch: vi.fn(),
  setStoreId: vi.fn(),
  setCanonicalOrigin: vi.fn(),
  syncPostHogStore: vi.fn(),
  locationPath: "/az",
}));

vi.mock("wouter", () => ({
  useLocation: () => [mocks.locationPath, vi.fn()],
}));
vi.mock("@/lib/api-client", () => ({
  apiFetch: mocks.apiFetch,
}));
vi.mock("@/lib/store-context", () => ({
  setStoreId: mocks.setStoreId,
  setCanonicalOrigin: mocks.setCanonicalOrigin,
}));
vi.mock("@/lib/posthog", () => ({
  syncPostHogStore: mocks.syncPostHogStore,
}));

const STORE_ID = "11111111-2222-3333-4444-555555555555";

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function setLocation(url: string) {
  const replace = vi.fn();
  const parsed = new URL(url);
  Object.defineProperty(window, "location", {
    configurable: true,
    value: {
      href: parsed.toString(),
      hostname: parsed.hostname,
      pathname: parsed.pathname,
      origin: parsed.origin,
      replace,
      reload: vi.fn(),
    },
  });
  return replace;
}

async function loadGate() {
  const mod = await import("@/components/StoreHostGate");
  return mod.StoreHostGate;
}

beforeEach(() => {
  vi.resetModules();
  vi.unstubAllEnvs();
  mocks.apiFetch.mockReset();
  mocks.setStoreId.mockReset();
  mocks.setCanonicalOrigin.mockReset();
  mocks.syncPostHogStore.mockReset();
  mocks.locationPath = "/az";
  delete window.__SATIO_STORE__;
  vi.stubEnv("VITE_PLATFORM_DOMAIN", "satio.example");
  vi.stubEnv("VITE_LEGACY_FIRST_STORE_HOSTS", "");
});

afterEach(() => {
  cleanup();
  vi.unstubAllEnvs();
});

describe("StoreHostGate on own domains (#634)", () => {
  it("shows temporarily closed when a paused store is opened on its own domain, and sets store context once", async () => {
    setLocation("https://gulnar.az/az");
    mocks.apiFetch.mockResolvedValueOnce(
      jsonResponse({
        id: STORE_ID,
        status: "active",
        paused: true,
        primary_origin: "https://gulnar.az",
      }),
    );

    const StoreHostGate = await loadGate();
    render(React.createElement(StoreHostGate, null, React.createElement("div", null, "STOREFRONT")));

    expect(await screen.findByText(/Mağaza müvəqqəti bağlıdır/)).toBeTruthy();
    expect(screen.queryByText("STOREFRONT")).toBeNull();
    expect(mocks.apiFetch).toHaveBeenCalledTimes(1);
    expect(mocks.apiFetch).toHaveBeenCalledWith("/public/store-by-host?host=gulnar.az");
    expect(mocks.setStoreId).toHaveBeenCalledWith(STORE_ID);
    expect(mocks.setCanonicalOrigin).toHaveBeenCalledWith("https://gulnar.az");
    expect(mocks.syncPostHogStore).toHaveBeenCalledWith(STORE_ID);
  });

  it("shows coming soon when a provisioning store is opened on its own domain", async () => {
    setLocation("https://gulnar.az/az");
    mocks.apiFetch.mockResolvedValueOnce(
      jsonResponse({
        id: STORE_ID,
        status: "provisioning",
        paused: false,
        primary_origin: "https://gulnar.az",
      }),
    );

    const StoreHostGate = await loadGate();
    render(React.createElement(StoreHostGate, null, React.createElement("div", null, "STOREFRONT")));

    expect(await screen.findByText(/Tezliklə açılır/)).toBeTruthy();
    expect(screen.queryByText("STOREFRONT")).toBeNull();
    expect(mocks.setStoreId).toHaveBeenCalledWith(STORE_ID);
  });

  it("renders children and keeps /admin open for a paused store on its own domain", async () => {
    setLocation("https://gulnar.az/admin");
    mocks.locationPath = "/admin";
    window.__SATIO_STORE__ = {
      host: "gulnar.az",
      id: STORE_ID,
      status: "active",
      paused: true,
      primary_origin: "https://gulnar.az",
    };

    const StoreHostGate = await loadGate();
    render(React.createElement(StoreHostGate, null, React.createElement("div", null, "ADMIN_OK")));

    expect(await screen.findByText("ADMIN_OK")).toBeTruthy();
    expect(mocks.apiFetch).not.toHaveBeenCalled();
    expect(mocks.setStoreId).toHaveBeenCalledWith(STORE_ID);
  });

  it("redirects www of an own domain to apex when store-by-host returns 404", async () => {
    const replace = setLocation("https://www.gulnar.az/az/products");
    mocks.apiFetch.mockResolvedValueOnce(jsonResponse({ error: "Store not found" }, 404));

    const StoreHostGate = await loadGate();
    render(React.createElement(StoreHostGate, null, React.createElement("div", null, "STOREFRONT")));

    await waitFor(() => expect(replace).toHaveBeenCalledWith("https://gulnar.az/az/products"));
    expect(mocks.apiFetch).toHaveBeenCalledTimes(1);
  });

  it("bypasses store-by-host on LEGACY_FIRST_STORE_HOSTS, localhost, and platform apex", async () => {
    vi.stubEnv("VITE_LEGACY_FIRST_STORE_HOSTS", "old.example.app, legacy.az");

    for (const url of ["https://old.example.app/az", "http://localhost/az", "https://satio.example/az"]) {
      vi.resetModules();
      mocks.apiFetch.mockReset();
      setLocation(url);
      const StoreHostGate = await loadGate();
      render(React.createElement(StoreHostGate, null, React.createElement("div", null, "PLATFORM_OK")));
      expect(screen.getByText("PLATFORM_OK")).toBeTruthy();
      expect(mocks.apiFetch).not.toHaveBeenCalled();
      cleanup();
    }
  });
});
