// @vitest-environment jsdom
// #502 (docs/design-notes/delivery-v2-phase-2.md §2.3, spec FR-17): the optional map pin at checkout.
import { describe, it, expect, vi, afterEach } from "vitest";
import React from "react";
import { render, fireEvent, screen, cleanup, waitFor, act } from "@testing-library/react";
import { deliveryLocationBody, isInAzerbaijan } from "@/lib/maps/location";

const h = React.createElement;
const maps = vi.hoisted(() => ({
  key: "", load: vi.fn(), click: null as null | ((e: { latLng: { lat: () => number; lng: () => number } }) => void),
  centers: [] as unknown[],
}));
vi.mock("@/lib/i18n/context");
vi.mock("@/lib/maps/google-maps", () => ({ mapsBrowserKey: () => maps.key, loadGoogleMaps: maps.load }));

import { MapPinPicker } from "@/components/delivery/MapPinPicker";

function fakeApi(suggestions: { placeId: string; text: string; lat: number; lng: number }[] = []) {
  const listener = { remove: () => {} };
  return {
    Map: class {
      constructor(_el: unknown, options: { center: unknown }) { maps.centers.push(options.center); }
      panTo() {} setZoom() {}
      addListener(_ev: string, fn: typeof maps.click) { maps.click = fn; return listener; }
    },
    Marker: class { setPosition() {} getPosition() { return null; } addListener() { return listener; } },
    AutocompleteSessionToken: class {},
    AutocompleteSuggestion: {
      fetchAutocompleteSuggestions: vi.fn(async () => ({
        suggestions: suggestions.map((s) => ({
          placePrediction: {
            placeId: s.placeId, text: { text: s.text },
            toPlace: () => ({ fetchFields: async () => ({ place: { id: s.placeId, formattedAddress: `${s.text}, Bakı`,
              location: { lat: () => s.lat, lng: () => s.lng } } }) }),
          },
        })),
      })),
    },
  };
}

function stubGeolocationDenied() {
  const geo = { getCurrentPosition: (_ok: unknown, fail: () => void) => fail() };
  Object.defineProperty(navigator, "geolocation", { value: geo, configurable: true });
}

function stubGeolocation(lat: number, lng: number) {
  const geo = { getCurrentPosition: (ok: (p: { coords: { latitude: number; longitude: number } }) => void) =>
    ok({ coords: { latitude: lat, longitude: lng } }) };
  Object.defineProperty(navigator, "geolocation", { value: geo, configurable: true });
}

afterEach(() => { cleanup(); maps.key = ""; maps.load.mockReset(); maps.click = null; maps.centers = []; });

describe("delivery pin helpers", () => {
  it("keeps a pin only inside Azerbaijan and sends a place id only for a suggestion", () => {
    expect(isInAzerbaijan({ lat: 40.4093, lng: 49.8671 })).toBe(true);
    expect(isInAzerbaijan({ lat: 48.8566, lng: 2.3522 })).toBe(false);
    expect(deliveryLocationBody(null)).toBeUndefined();
    expect(deliveryLocationBody({ lat: 40.40930049, lng: 49.8671, source: "autocomplete", placeId: "p1" }))
      .toEqual({ lat: 40.4093, lng: 49.8671, source: "autocomplete", place_id: "p1" });
    expect(deliveryLocationBody({ lat: 40.4, lng: 49.8, source: "pin", placeId: "p1" }))
      .toEqual({ lat: 40.4, lng: 49.8, source: "pin" });
    expect(deliveryLocationBody({ lat: 48.8, lng: 2.3, source: "pin" })).toBeUndefined();
  });
});

describe("MapPinPicker", () => {
  it("shows nothing without a key, so checkout keeps the text address alone", () => {
    const { container } = render(h(MapPinPicker, { idPrefix: "t", value: null, onChange: () => {} }));
    expect(container.innerHTML).toBe("");
    expect(maps.load).not.toHaveBeenCalled();
  });

  it("loads the map only when opened, and 'my location' sets a pin", async () => {
    maps.key = "test-key";
    maps.load.mockResolvedValue(fakeApi());
    stubGeolocation(40.4093, 49.8671);
    const onChange = vi.fn();
    render(h(MapPinPicker, { idPrefix: "t", value: null, onChange }));
    expect(maps.load).not.toHaveBeenCalled();
    fireEvent.click(screen.getByText("Delivery.mapOpen"));
    await waitFor(() => expect(screen.getByText("Delivery.mapHint")).toBeTruthy());
    fireEvent.click(screen.getByText("Delivery.mapMyLocation"));
    expect(onChange).toHaveBeenCalledWith({ lat: 40.4093, lng: 49.8671, source: "pin" });
  });

  it("refuses a location outside Azerbaijan with a notice", async () => {
    maps.key = "test-key";
    maps.load.mockResolvedValue(fakeApi());
    stubGeolocation(48.8566, 2.3522);
    const onChange = vi.fn();
    render(h(MapPinPicker, { idPrefix: "t", value: null, onChange }));
    fireEvent.click(screen.getByText("Delivery.mapOpen"));
    await waitFor(() => expect(screen.getByText("Delivery.mapHint")).toBeTruthy());
    fireEvent.click(screen.getByText("Delivery.mapMyLocation"));
    expect(onChange).not.toHaveBeenCalled();
    expect(screen.getByText("Delivery.mapOutside")).toBeTruthy();
  });

  it("falls back to the text address when the map fails to load", async () => {
    maps.key = "test-key";
    maps.load.mockRejectedValue(new Error("blocked"));
    render(h(MapPinPicker, { idPrefix: "t", value: null, onChange: () => {} }));
    fireEvent.click(screen.getByText("Delivery.mapOpen"));
    await waitFor(() => expect(screen.getByText("Delivery.mapFailed")).toBeTruthy());
  });

  it("a picked suggestion sets an autocomplete pin and offers its address text", async () => {
    maps.key = "test-key";
    maps.load.mockResolvedValue(fakeApi([{ placeId: "p1", text: "Nizami küçəsi 3", lat: 40.4093, lng: 49.8671 }]));
    const onChange = vi.fn();
    const onAddressSuggested = vi.fn();
    render(h(MapPinPicker, { idPrefix: "t", value: null, onChange, onAddressSuggested }));
    fireEvent.click(screen.getByText("Delivery.mapOpen"));
    const search = await screen.findByPlaceholderText("Delivery.mapSearchPlaceholder");
    fireEvent.change(search, { target: { value: "Nizami" } });
    const option = await screen.findByText("Nizami küçəsi 3", {}, { timeout: 2000 });
    await act(async () => { fireEvent.click(option); });
    await waitFor(() => expect(onChange).toHaveBeenCalledWith({ lat: 40.4093, lng: 49.8671, source: "autocomplete", placeId: "p1" }));
    expect(onAddressSuggested).toHaveBeenCalledWith("Nizami küçəsi 3, Bakı");
    const api = await maps.load.mock.results[0]!.value as ReturnType<typeof fakeApi>;
    await new Promise((r) => setTimeout(r, 450));
    expect(api.AutocompleteSuggestion.fetchAutocompleteSuggestions).toHaveBeenCalledTimes(1);
  });

  it("lets the customer place the pin by hand when their location is refused (E-16)", async () => {
    maps.key = "test-key";
    maps.load.mockResolvedValue(fakeApi());
    stubGeolocationDenied();
    const onChange = vi.fn();
    render(h(MapPinPicker, { idPrefix: "t", value: null, onChange }));
    fireEvent.click(screen.getByText("Delivery.mapOpen"));
    await waitFor(() => expect(maps.click).not.toBeNull());
    fireEvent.click(screen.getByText("Delivery.mapMyLocation"));
    expect(screen.getByText("Delivery.mapLocationDenied")).toBeTruthy();
    act(() => maps.click!({ latLng: { lat: () => 40.41, lng: () => 49.86 } }));
    expect(onChange).toHaveBeenCalledWith({ lat: 40.41, lng: 49.86, source: "pin" });
  });

  it("opens on a saved pin, giving Google only the point", async () => {
    maps.key = "test-key";
    maps.load.mockResolvedValue(fakeApi());
    render(h(MapPinPicker, { idPrefix: "t", value: { lat: 40.4, lng: 49.8, source: "autocomplete", placeId: "p1" }, onChange: () => {} }));
    fireEvent.click(screen.getByText("Delivery.mapChange"));
    await waitFor(() => expect(maps.centers).toHaveLength(1));
    expect(maps.centers[0]).toEqual({ lat: 40.4, lng: 49.8 });
  });
});
