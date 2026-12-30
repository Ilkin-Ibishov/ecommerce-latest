// @vitest-environment jsdom
import { describe, it, expect, beforeEach } from "vitest";
import { readStored, writeStored } from "@/lib/safe-storage";
import { isStoredPromo } from "@/lib/cart/coupon-items";
import { getRecentlyViewedIds } from "@/components/storefront/RecentlyViewed";
import { readCachedSettings, isCacheStale, DEFAULT_SETTINGS, SETTINGS_BUILD_ID } from "@/lib/settings/context";

const isList = (v: unknown): v is unknown[] => Array.isArray(v);

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
});

describe("safe storage", () => {
  it("removes unparsable JSON and returns null", () => {
    localStorage.setItem("k", "{oops");
    expect(readStored("k", isList)).toBeNull();
    expect(localStorage.getItem("k")).toBeNull();
  });

  it("removes a value of the wrong shape and returns null", () => {
    sessionStorage.setItem("k", '{"a":1}');
    expect(readStored("k", isList, "session")).toBeNull();
    expect(sessionStorage.getItem("k")).toBeNull();
  });

  it("returns a good value and keeps it", () => {
    writeStored("k", [1]);
    expect(readStored("k", isList)).toEqual([1]);
    expect(localStorage.getItem("k")).toBe("[1]");
  });

  it("refuses a promo without a numeric discount, and a recently viewed list that is not a list", () => {
    expect(isStoredPromo({ code: "A", discount_amount: 2, description: null })).toBe(true);
    expect(isStoredPromo({ code: "A" })).toBe(false);
    localStorage.setItem("ilk_recently_viewed", '{"id":"p1"}');
    expect(getRecentlyViewedIds()).toEqual([]);
  });
});

describe("cached settings across deploys", () => {
  const cache = (settings: unknown, build: string) => {
    localStorage.setItem("site_settings", JSON.stringify(settings));
    localStorage.setItem("site_settings_build", build);
    localStorage.setItem("site_settings_cached_at", Date.now().toString());
  };
  const good = { ...DEFAULT_SETTINGS, updated_at: "2026-01-01T00:00:00Z" };

  it("uses a cache written by this build", () => {
    cache(good, SETTINGS_BUILD_ID);
    expect(readCachedSettings()).toEqual(good);
  });

  it("shows another build's cache at once and counts it as stale", () => {
    cache(good, "older-build");
    expect(readCachedSettings()).toEqual(good);
    expect(isCacheStale()).toBe(true);
  });

  it("drops a cache with a missing field and counts it as stale", () => {
    cache({ updated_at: good.updated_at }, SETTINGS_BUILD_ID);
    expect(readCachedSettings()).toBeNull();
    expect(localStorage.getItem("site_settings")).toBeNull();
    expect(isCacheStale()).toBe(true);
  });
});
