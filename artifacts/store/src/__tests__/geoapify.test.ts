// @vitest-environment jsdom
// #595: Geoapify autocomplete & reverse-geocode client unit tests.
import { describe, it, expect, vi, afterEach } from "vitest";
import { clearPlaceSearchCache, mapSearchKey, reverseGeocode, searchPlaces } from "@/lib/maps/geoapify";

afterEach(() => {
  vi.unstubAllEnvs();
  clearPlaceSearchCache();
});

describe("geoapify client", () => {
  it("returns empty/null without making requests when VITE_MAP_SEARCH_KEY is unset", async () => {
    vi.stubEnv("VITE_MAP_SEARCH_KEY", "");
    const fetchImpl = vi.fn();
    expect(mapSearchKey()).toBe("");
    expect(await searchPlaces({ query: "Nizami", language: "az", fetchImpl })).toEqual([]);
    expect(await reverseGeocode({ lat: 40.4093, lng: 49.8671, language: "az", fetchImpl })).toBeNull();
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("filters autocomplete requests to Azerbaijan and drops out-of-bounds results", async () => {
    vi.stubEnv("VITE_MAP_SEARCH_KEY", "geo-key");
    const fetchImpl = vi.fn(async (_input: RequestInfo | URL) => new Response(JSON.stringify({
      results: [
        { place_id: "p1", formatted: "Nizami küçəsi 3, Bakı", lat: 40.4093004, lon: 49.8671001 },
        { place_id: "p2", formatted: "Paris", lat: 48.8566, lon: 2.3522 },
      ],
    }), { status: 200 }));

    const res = await searchPlaces({ query: "Nizami", language: "az", fetchImpl });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    const url = String(fetchImpl.mock.calls[0]![0]);
    expect(url).toContain("https://api.geoapify.com/v1/geocode/autocomplete?");
    expect(url).toContain("filter=countrycode%3Aaz");
    expect(url).toContain("lang=az");
    expect(res).toEqual([
      { placeId: "p1", label: "Nizami küçəsi 3, Bakı", address: "Nizami küçəsi 3, Bakı", lat: 40.4093, lng: 49.8671 },
    ]);
  });

  it("returns [] on quota exhaustion (429) or network errors", async () => {
    vi.stubEnv("VITE_MAP_SEARCH_KEY", "geo-key");
    const quota = vi.fn(async () => new Response("limit", { status: 429 }));
    expect(await searchPlaces({ query: "Nizami", language: "az", fetchImpl: quota })).toEqual([]);
    const offline = vi.fn(async () => { throw new Error("network"); });
    expect(await searchPlaces({ query: "Nizami", language: "az", fetchImpl: offline })).toEqual([]);
  });

  it("reverse-geocodes points in Azerbaijan and returns null on failure or outside AZ", async () => {
    vi.stubEnv("VITE_MAP_SEARCH_KEY", "geo-key");
    const ok = vi.fn(async () => new Response(JSON.stringify({
      results: [{ formatted: "28 May küçəsi 12, Bakı" }],
    }), { status: 200 }));
    expect(await reverseGeocode({ lat: 40.4093, lng: 49.8671, language: "az", fetchImpl: ok }))
      .toBe("28 May küçəsi 12, Bakı");
    expect(await reverseGeocode({ lat: 48.8566, lng: 2.3522, language: "az", fetchImpl: ok })).toBeNull();
    const fail = vi.fn(async () => new Response("err", { status: 500 }));
    expect(await reverseGeocode({ lat: 40.4093, lng: 49.8671, language: "az", fetchImpl: fail })).toBeNull();
  });

  it("answers a repeated search from memory and never caches a failure (#628)", async () => {
    vi.stubEnv("VITE_MAP_SEARCH_KEY", "geo-key");
    const fail = vi.fn(async () => new Response("limit", { status: 429 }));
    expect(await searchPlaces({ query: "Nizami", language: "az", fetchImpl: fail })).toEqual([]);
    const ok = vi.fn(async () => new Response(JSON.stringify({
      results: [{ place_id: "p1", formatted: "Nizami küçəsi 3, Bakı", lat: 40.4093, lon: 49.8671 }],
    }), { status: 200 }));
    const first = await searchPlaces({ query: "Nizami", language: "az", fetchImpl: ok });
    const again = await searchPlaces({ query: "nizami ", language: "az", fetchImpl: ok });
    expect(again).toEqual(first);
    expect(first).toHaveLength(1);
    expect(ok).toHaveBeenCalledTimes(1);
    await searchPlaces({ query: "Nizami", language: "ru", fetchImpl: ok });
    expect(ok).toHaveBeenCalledTimes(2);
  });
});
