// @vitest-environment jsdom
// #502: the Google Maps script loads only with a key, once, limited to Azerbaijan.
import { describe, it, expect, vi, afterEach } from "vitest";

afterEach(() => {
  vi.unstubAllEnvs();
  vi.resetModules();
  document.head.querySelectorAll("script").forEach((s) => s.remove());
  delete (window as unknown as Record<string, unknown>).google;
});

describe("loadGoogleMaps", () => {
  it("does not load without a key", async () => {
    vi.stubEnv("VITE_GOOGLE_MAPS_BROWSER_KEY", "");
    const { loadGoogleMaps, mapsBrowserKey } = await import("@/lib/maps/google-maps");
    expect(mapsBrowserKey()).toBe("");
    await expect(loadGoogleMaps("az")).rejects.toThrow("No Google Maps key");
    expect(document.head.querySelector("script")).toBeNull();
  });

  it("adds one script with the key and region AZ, then joins the three libraries", async () => {
    vi.stubEnv("VITE_GOOGLE_MAPS_BROWSER_KEY", "test-key");
    const { loadGoogleMaps } = await import("@/lib/maps/google-maps");
    const first = loadGoogleMaps("az");
    const second = loadGoogleMaps("az");
    const scripts = document.head.querySelectorAll("script");
    expect(scripts).toHaveLength(1);
    const url = new URL(scripts[0]!.src);
    expect(url.origin + url.pathname).toBe("https://maps.googleapis.com/maps/api/js");
    expect(url.searchParams.get("key")).toBe("test-key");
    expect(url.searchParams.get("region")).toBe("AZ");
    expect(url.searchParams.get("loading")).toBe("async");
    const libs: Record<string, Record<string, unknown>> = { maps: { Map: "M" }, marker: { Marker: "K" }, places: { AutocompleteSuggestion: "S" } };
    (window as unknown as Record<string, unknown>).google = { maps: { importLibrary: async (name: string) => libs[name] } };
    const callback = (window as unknown as Record<string, () => void>)[url.searchParams.get("callback")!]!;
    callback();
    await expect(first).resolves.toMatchObject({ Map: "M", Marker: "K", AutocompleteSuggestion: "S" });
    expect(second).toBe(first);
  });
});
