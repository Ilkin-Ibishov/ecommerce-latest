// @vitest-environment jsdom
// #626, #627: a map that cannot start must not take checkout down, and a place picked in the map search must
// become the address instead of being dropped behind whatever the customer had typed.
import { describe, it, expect, vi, afterEach } from "vitest";
import React from "react";
import { render, fireEvent, screen, cleanup } from "@testing-library/react";
import { applyPickedPlace, EMPTY_ADDRESS_DETAILS, isVagueAddress } from "@/lib/address-details";

const h = React.createElement;
const state = vi.hoisted(() => ({ load: vi.fn(), searchPlaces: vi.fn() }));

vi.mock("@/lib/i18n/context");
vi.mock("@/lib/maps/maplibre-map", () => ({ OPENFREEMAP_STYLE_URL: "https://tiles.example/style", loadMapLibre: state.load }));
vi.mock("@/lib/maps/geoapify", () => ({
  mapSearchKey: () => "geo-key",
  preconnectMapSearch: () => {},
  searchPlaces: state.searchPlaces,
  reverseGeocode: vi.fn(),
}));

import { MapPinPicker } from "@/components/delivery/MapPinPicker";

/** MapLibre on a device without WebGL2: the Map constructor throws. */
function noWebGlMapLibre() {
  return {
    Map: class { constructor() { throw new Error("WebGL2 is required to display this map."); } },
    Marker: class { on() {} },
    NavigationControl: class {},
  };
}

afterEach(() => {
  cleanup();
  state.load.mockReset();
  state.searchPlaces.mockReset();
});

describe("applyPickedPlace", () => {
  it("puts the picked place into the address and keeps what was typed as the landmark", () => {
    const out = applyPickedPlace("nəsimi", EMPTY_ADDRESS_DETAILS, "Nizami küçəsi 3, Bakı");
    expect(out.address).toBe("Nizami küçəsi 3, Bakı");
    expect(out.details.landmark).toBe("nəsimi");
  });

  it("keeps an existing landmark and drops typed text the picked name already holds", () => {
    const withLandmark = { ...EMPTY_ADDRESS_DETAILS, landmark: "metro yanı" };
    expect(applyPickedPlace("nəsimi", withLandmark, "Nizami 3").details.landmark).toBe("metro yanı");
    expect(applyPickedPlace("nizami", EMPTY_ADDRESS_DETAILS, "Nizami küçəsi 3").details.landmark).toBe("");
    expect(applyPickedPlace("", EMPTY_ADDRESS_DETAILS, "Nizami küçəsi 3").details.landmark).toBe("");
  });
});

describe("isVagueAddress", () => {
  it("flags text with no house number only when there is no map pin", () => {
    expect(isVagueAddress("nəsimi", false)).toBe(true);
    expect(isVagueAddress("nəsimi", true)).toBe(false);
    expect(isVagueAddress("Nizami küçəsi 3", false)).toBe(false);
    expect(isVagueAddress("  ", false)).toBe(false);
  });
});

describe("MapPinPicker without WebGL2", () => {
  it("shows the map-failed notice instead of crashing and keeps the place search", async () => {
    state.load.mockResolvedValue(noWebGlMapLibre());
    state.searchPlaces.mockResolvedValue([
      { placeId: "p1", label: "Nizami küçəsi 3, Bakı", address: "Nizami küçəsi 3, Bakı", lat: 40.4093, lng: 49.8671 },
    ]);
    const onChange = vi.fn();
    const onAddressPicked = vi.fn();
    const onAddressSuggested = vi.fn();
    render(h(MapPinPicker, { idPrefix: "t", value: null, onChange, onAddressPicked, onAddressSuggested }));
    fireEvent.click(screen.getByText("Delivery.mapOpen"));

    expect(await screen.findByText("Delivery.mapFailed")).toBeTruthy();
    const search = screen.getByPlaceholderText("Delivery.mapSearchPlaceholder");
    fireEvent.change(search, { target: { value: "Nizami" } });
    await screen.findByText("Nizami küçəsi 3, Bakı", {}, { timeout: 2000 });
    fireEvent.keyDown(search, { key: "ArrowDown" });
    fireEvent.keyDown(search, { key: "Enter" });

    expect(onChange).toHaveBeenCalledWith({ lat: 40.4093, lng: 49.8671, source: "autocomplete", placeId: "p1" });
    expect(onAddressPicked).toHaveBeenCalledWith("Nizami küçəsi 3, Bakı");
    expect(onAddressSuggested).not.toHaveBeenCalled();
  });

  it("says it is searching at once and says so when nothing is found (#628)", async () => {
    state.load.mockResolvedValue(noWebGlMapLibre());
    let answer: (v: unknown[]) => void = () => {};
    state.searchPlaces.mockReturnValue(new Promise((resolve) => { answer = resolve; }));
    render(h(MapPinPicker, { idPrefix: "t", value: null, onChange: vi.fn() }));
    fireEvent.click(screen.getByText("Delivery.mapOpen"));
    const search = await screen.findByPlaceholderText("Delivery.mapSearchPlaceholder");
    fireEvent.change(search, { target: { value: "xyzxyz" } });
    expect(screen.getByText("Delivery.mapSearching")).toBeTruthy();
    await vi.waitFor(() => expect(state.searchPlaces).toHaveBeenCalled());
    answer([]);
    expect(await screen.findByText("Delivery.mapSearchEmpty")).toBeTruthy();
  });
});
