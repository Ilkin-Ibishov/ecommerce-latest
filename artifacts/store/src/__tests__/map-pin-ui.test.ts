// @vitest-environment jsdom
// #595 (docs/design-notes/free-checkout-map.md): free cardless MapLibre + OpenFreeMap + Geoapify checkout map pin.
import { describe, it, expect, vi, afterEach } from "vitest";
import React from "react";
import { render, fireEvent, screen, cleanup, waitFor, act } from "@testing-library/react";
import { cityCenter, DEFAULT_MAP_CENTER, deliveryLocationBody, isInAzerbaijan } from "@/lib/maps/location";

const h = React.createElement;
const state = vi.hoisted(() => ({
  load: vi.fn(),
  searchKey: "",
  searchPlaces: vi.fn(),
  reverseGeocode: vi.fn(),
  click: null as null | ((e: { lngLat: { lat: number; lng: number } }) => void),
  error: null as null | (() => void),
  dragend: null as null | (() => void),
  controls: 0,
  markerPos: { lat: 40.4, lng: 49.8 },
  centers: [] as [number, number][],
  zooms: [] as number[],
  setZooms: [] as number[],
}));

vi.mock("@/lib/i18n/context");
vi.mock("@/lib/maps/maplibre-map", () => ({
  OPENFREEMAP_STYLE_URL: "https://tiles.openfreemap.org/styles/liberty",
  loadMapLibre: state.load,
}));
vi.mock("@/lib/maps/geoapify", () => ({
  mapSearchKey: () => state.searchKey,
  preconnectMapSearch: () => {},
  searchPlaces: state.searchPlaces,
  reverseGeocode: state.reverseGeocode,
}));

import { MapPinPicker } from "@/components/delivery/MapPinPicker";

function fakeMapLibre() {
  return {
    Map: class {
      constructor(options: { center: [number, number]; zoom: number }) {
        state.centers.push(options.center);
        state.zooms.push(options.zoom);
      }
      on(event: string, fn: (e?: { lngLat: { lat: number; lng: number } }) => void) {
        if (event === "click") state.click = fn as typeof state.click;
        if (event === "error") state.error = fn as typeof state.error;
      }
      addControl() { state.controls++; }
      flyTo() {}
      setZoom(z: number) { state.setZooms.push(z); }
      remove() {}
    },
    Marker: class {
      setLngLat([lng, lat]: [number, number]) { state.markerPos = { lat, lng }; return this; }
      getLngLat() { return state.markerPos; }
      addTo() { return this; }
      remove() {}
      on(event: string, fn: () => void) { if (event === "dragend") state.dragend = fn; }
    },
    NavigationControl: class {},
  };
}

function stubGeolocationDenied() {
  const geo = { getCurrentPosition: (_ok: unknown, fail: () => void) => fail() };
  Object.defineProperty(navigator, "geolocation", { value: geo, configurable: true });
}

function stubGeolocation(lat: number, lng: number) {
  const geo = {
    getCurrentPosition: (ok: (p: { coords: { latitude: number; longitude: number } }) => void) =>
      ok({ coords: { latitude: lat, longitude: lng } }),
  };
  Object.defineProperty(navigator, "geolocation", { value: geo, configurable: true });
}

afterEach(() => {
  cleanup();
  state.load.mockReset();
  state.searchKey = "";
  state.searchPlaces.mockReset();
  state.reverseGeocode.mockReset();
  state.click = null;
  state.error = null;
  state.dragend = null;
  state.controls = 0;
  state.centers = [];
  state.zooms = [];
  state.setZooms = [];
});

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

  it("maps delivery cities to their coordinates and falls back to Baku", () => {
    expect(cityCenter("Gəncə")).toEqual({ lat: 40.6828, lng: 46.3606 });
    expect(cityCenter("Sumqayıt")).toEqual({ lat: 40.5897, lng: 49.6686 });
    expect(cityCenter("Unknown town")).toEqual(DEFAULT_MAP_CENTER);
  });
});

describe("MapPinPicker", () => {
  it("always shows both map and one-tap location buttons even without a search key", () => {
    render(h(MapPinPicker, { idPrefix: "t", value: null, onChange: () => {} }));
    expect(screen.getByText("Delivery.mapOpen")).toBeTruthy();
    expect(screen.getByText("Delivery.mapMyLocation")).toBeTruthy();
    expect(state.load).not.toHaveBeenCalled();
  });

  it("one-tap device location opens the zoomed map and reverse-geocodes when search key is set", async () => {
    state.searchKey = "geo-key";
    state.load.mockResolvedValue(fakeMapLibre());
    state.reverseGeocode.mockResolvedValue("Nizami küçəsi 3, Bakı");
    stubGeolocation(40.4093, 49.8671);
    const onChange = vi.fn();
    const onAddressSuggested = vi.fn();
    render(h(MapPinPicker, { idPrefix: "t", value: null, onChange, onAddressSuggested }));
    fireEvent.click(screen.getByText("Delivery.mapMyLocation"));
    expect(onChange).toHaveBeenCalledWith({ lat: 40.4093, lng: 49.8671, source: "pin" });
    await waitFor(() => expect(state.zooms).toEqual([17]));
    expect(state.controls).toBe(1);
    await waitFor(() => expect(onAddressSuggested).toHaveBeenCalledWith("Nizami küçəsi 3, Bakı"));
  });

  it("refuses a location outside Azerbaijan with a notice without opening the map", () => {
    stubGeolocation(48.8566, 2.3522);
    const onChange = vi.fn();
    render(h(MapPinPicker, { idPrefix: "t", value: null, onChange }));
    fireEvent.click(screen.getByText("Delivery.mapMyLocation"));
    expect(onChange).not.toHaveBeenCalled();
    expect(screen.getByText("Delivery.mapOutside")).toBeTruthy();
    expect(state.load).not.toHaveBeenCalled();
  });

  it("hides only the search box when VITE_MAP_SEARCH_KEY is missing, while map and click still work", async () => {
    state.load.mockResolvedValue(fakeMapLibre());
    const onChange = vi.fn();
    render(h(MapPinPicker, { idPrefix: "t", value: null, city: "Gəncə", onChange }));
    fireEvent.click(screen.getByText("Delivery.mapOpen"));
    await waitFor(() => expect(state.click).not.toBeNull());
    expect(screen.queryByPlaceholderText("Delivery.mapSearchPlaceholder")).toBeNull();
    expect(state.centers[0]).toEqual([46.3606, 40.6828]);
    expect(state.controls).toBe(1);
    act(() => state.click!({ lngLat: { lat: 40.68, lng: 46.36 } }));
    expect(onChange).toHaveBeenCalledWith({ lat: 40.68, lng: 46.36, source: "pin" });
  });

  it("falls back to the text address when MapLibre fails to load or emits a runtime error", async () => {
    state.load.mockRejectedValueOnce(new Error("blocked"));
    render(h(MapPinPicker, { idPrefix: "t", value: null, onChange: () => {} }));
    fireEvent.click(screen.getByText("Delivery.mapOpen"));
    await waitFor(() => expect(screen.getByText("Delivery.mapFailed")).toBeTruthy());
    fireEvent.click(screen.getByText("Delivery.mapDone"));

    state.load.mockResolvedValueOnce(fakeMapLibre());
    fireEvent.click(screen.getByText("Delivery.mapOpen"));
    await waitFor(() => expect(state.error).not.toBeNull());
    act(() => state.error!());
    await waitFor(() => expect(screen.getByText("Delivery.mapFailed")).toBeTruthy());
  });

  it("supports keyboard selection and Escape dismissal in Geoapify autocomplete", async () => {
    state.searchKey = "geo-key";
    state.load.mockResolvedValue(fakeMapLibre());
    state.searchPlaces.mockResolvedValue([
      { placeId: "p1", label: "Nizami küçəsi 3, Bakı", address: "Nizami küçəsi 3, Bakı", lat: 40.4093, lng: 49.8671 },
    ]);
    const onChange = vi.fn();
    const onAddressSuggested = vi.fn();
    render(h(MapPinPicker, { idPrefix: "t", value: null, onChange, onAddressSuggested }));
    fireEvent.click(screen.getByText("Delivery.mapOpen"));
    const search = await screen.findByPlaceholderText("Delivery.mapSearchPlaceholder");
    expect(screen.getByText("Delivery.mapSearchAttribution")).toBeTruthy();

    fireEvent.change(search, { target: { value: "Nizami" } });
    await screen.findByText("Nizami küçəsi 3, Bakı", {}, { timeout: 2000 });
    fireEvent.keyDown(search, { key: "Escape" });
    expect(screen.queryByRole("listbox")).toBeNull();

    fireEvent.change(search, { target: { value: "Nizami 3" } });
    await screen.findByText("Nizami küçəsi 3, Bakı", {}, { timeout: 2000 });
    fireEvent.keyDown(search, { key: "ArrowDown" });
    fireEvent.keyDown(search, { key: "Enter" });
    expect(onChange).toHaveBeenCalledWith({ lat: 40.4093, lng: 49.8671, source: "autocomplete", placeId: "p1" });
    expect(onAddressSuggested).toHaveBeenCalledWith("Nizami küçəsi 3, Bakı");
  });

  it("lets the customer place the pin by hand when location permission is denied and clear it", async () => {
    state.load.mockResolvedValue(fakeMapLibre());
    stubGeolocationDenied();
    const onChange = vi.fn();
    render(h(MapPinPicker, { idPrefix: "t", value: { lat: 40.4, lng: 49.8, source: "pin" }, onChange }));
    fireEvent.click(screen.getByText("Delivery.mapMyLocation"));
    expect(screen.getByText("Delivery.mapLocationDenied")).toBeTruthy();
    fireEvent.click(screen.getByText("Delivery.mapChange"));
    await waitFor(() => expect(state.click).not.toBeNull());
    fireEvent.click(screen.getByText("Delivery.mapClear"));
    expect(onChange).toHaveBeenCalledWith(null);
  });
});
