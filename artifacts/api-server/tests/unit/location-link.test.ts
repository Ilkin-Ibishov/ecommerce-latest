import { describe, it, expect, vi } from "vitest";
import { isGoogleHost, pointInGoogleUrl, resolveLocationLink } from "../../src/lib/location-link";

// #505 (spec 12.2, FR-23, E-20): reading a pin from what a customer sent on WhatsApp.
const redirect = (location: string) => ({ status: 302, headers: { get: (n: string) => (n.toLowerCase() === "location" ? location : null) } });

describe("resolveLocationLink", () => {
  it("reads plain coordinates", async () => {
    expect(await resolveLocationLink(" 40.4093, 49.8671 ")).toEqual({ ok: true, point: { lat: 40.4093, lng: 49.8671 } });
  });

  it("reads the usual Google Maps link shapes", async () => {
    const cases = [
      "https://maps.google.com/maps?q=40.4093%2C49.8671&z=17&hl=en",
      "https://www.google.com/maps/search/?api=1&query=40.4093,49.8671",
      "https://www.google.com/maps/@40.4093,49.8671,17z",
      "https://www.google.com/maps/place/Nizami+St/@40.40,49.86,17z/data=!3m1!4b1!4m6!3m5!1s0x0:0x0!8m2!3d40.4093!4d49.8671",
      "Mənim yerim: https://www.google.com/maps?q=loc:40.4093,49.8671 gəlin",
    ];
    for (const text of cases) {
      expect(await resolveLocationLink(text), text).toEqual({ ok: true, point: { lat: 40.4093, lng: 49.8671 } });
    }
  });

  it("follows a short link only while it stays on Google", async () => {
    const fetchFn = vi.fn()
      .mockResolvedValueOnce(redirect("https://www.google.com/maps/place/@40.4093,49.8671,17z"));
    expect(await resolveLocationLink("https://maps.app.goo.gl/AbC123", fetchFn))
      .toEqual({ ok: true, point: { lat: 40.4093, lng: 49.8671 } });
    expect(fetchFn).toHaveBeenCalledTimes(1);
    expect(fetchFn.mock.calls[0]![1]).toMatchObject({ redirect: "manual" });

    const evil = vi.fn().mockResolvedValueOnce(redirect("https://evil.example/maps?q=40.4,49.8"));
    expect(await resolveLocationLink("https://maps.app.goo.gl/AbC123", evil)).toEqual({ ok: false, error: "not_google" });
  });

  it("refuses links from other sites without fetching them", async () => {
    const fetchFn = vi.fn();
    expect(await resolveLocationLink("https://maps.example.com/?q=40.4093,49.8671", fetchFn)).toEqual({ ok: false, error: "not_google" });
    expect(await resolveLocationLink("https://google.com.evil.io/maps/@40.4,49.8,17z", fetchFn)).toEqual({ ok: false, error: "not_google" });
    expect(fetchFn).not.toHaveBeenCalled();
  });

  it("answers an unknown format, a point abroad and a dead short link with a code", async () => {
    expect(await resolveLocationLink("Nizami küçəsi 3")).toEqual({ ok: false, error: "unknown_format" });
    expect(await resolveLocationLink("https://www.google.com/maps")).toEqual({ ok: false, error: "unknown_format" });
    expect(await resolveLocationLink("48.8566, 2.3522")).toEqual({ ok: false, error: "outside_azerbaijan" });
    const down = vi.fn().mockRejectedValueOnce(new Error("timeout"));
    expect(await resolveLocationLink("https://maps.app.goo.gl/x", down)).toEqual({ ok: false, error: "unreachable" });
  });
});

describe("resolveLocationLink edge cases", () => {
  it("refuses a link that only pretends to be Google with user info", async () => {
    const fetchFn = vi.fn();
    expect(await resolveLocationLink("https://google.com@evil.example/maps/@40.4,49.8,17z", fetchFn)).toEqual({ ok: false, error: "not_google" });
    expect(fetchFn).not.toHaveBeenCalled();
  });
  it("opens an http short link over https", async () => {
    const fetchFn = vi.fn().mockResolvedValueOnce(redirect("https://www.google.com/maps/@40.4093,49.8671,17z"));
    await resolveLocationLink("http://maps.app.goo.gl/AbC", fetchFn);
    expect(fetchFn.mock.calls[0]![0]).toBe("https://maps.app.goo.gl/AbC");
  });
  it("stops after five redirects", async () => {
    const fetchFn = vi.fn().mockResolvedValue(redirect("https://maps.app.goo.gl/again"));
    expect(await resolveLocationLink("https://maps.app.goo.gl/loop", fetchFn)).toEqual({ ok: false, error: "unknown_format" });
    expect(fetchFn).toHaveBeenCalledTimes(5);
  });
  it("calls a Google page without a point unreadable, not unreachable", async () => {
    const fetchFn = vi.fn().mockResolvedValueOnce({ status: 200, headers: { get: () => null } });
    expect(await resolveLocationLink("https://maps.app.goo.gl/name", fetchFn)).toEqual({ ok: false, error: "unknown_format" });
  });
  it("reads the address behind Google's consent page without opening it", async () => {
    const target = encodeURIComponent("https://www.google.com/maps/@40.4093,49.8671,17z");
    const fetchFn = vi.fn().mockResolvedValueOnce(redirect(`https://consent.google.com/ml?continue=${target}`));
    expect(await resolveLocationLink("https://maps.app.goo.gl/eu", fetchFn)).toEqual({ ok: true, point: { lat: 40.4093, lng: 49.8671 } });
    expect(fetchFn).toHaveBeenCalledTimes(1);
  });
});

describe("helpers", () => {
  it("know Google's hosts", () => {
    expect(isGoogleHost("www.google.com")).toBe(true);
    expect(isGoogleHost("maps.google.az")).toBe(true);
    expect(isGoogleHost("google.com.evil.io")).toBe(false);
  });
  it("finds no point in a link without one", () => {
    expect(pointInGoogleUrl(new URL("https://www.google.com/maps/place/Baku"))).toBeNull();
  });
});
