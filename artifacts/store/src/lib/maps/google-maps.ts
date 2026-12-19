// #502 (docs/design-notes/delivery-v2-phase-2.md §2.3): loads the Google Maps JavaScript API on demand. The key is the
// build variable VITE_GOOGLE_MAPS_BROWSER_KEY (restricted to the store's domains and to the Maps JavaScript and Places
// APIs; see docs/knowledgebase/google-maps.md). Without a key nothing loads and checkout keeps the text address alone.
// Only the parts of the API this app calls are typed here, so no type package is needed.

export interface LatLngLiteral {
  lat: number;
  lng: number;
}
export interface LatLng {
  lat(): number;
  lng(): number;
}
interface Listener {
  remove(): void;
}
export interface GoogleMap {
  panTo(point: LatLngLiteral): void;
  setZoom(zoom: number): void;
  addListener(event: "click", handler: (e: { latLng?: LatLng | null }) => void): Listener;
}
export interface GoogleMarker {
  setPosition(point: LatLngLiteral | null): void;
  getPosition(): LatLng | null | undefined;
  addListener(event: "dragend", handler: () => void): Listener;
}
export interface GooglePlace {
  id: string;
  location?: LatLng | null;
  formattedAddress?: string | null;
  fetchFields(options: { fields: string[] }): Promise<{ place: GooglePlace }>;
}
export interface PlacePrediction {
  placeId: string;
  text: { text: string };
  toPlace(): GooglePlace;
}
export type SessionToken = object;
export interface MapsApi {
  Map: new (el: HTMLElement, options: {
    center: LatLngLiteral; zoom: number; disableDefaultUI?: boolean; zoomControl?: boolean; gestureHandling?: string;
    clickableIcons?: boolean;
  }) => GoogleMap;
  Marker: new (options: { map: GoogleMap; position?: LatLngLiteral; draggable?: boolean }) => GoogleMarker;
  AutocompleteSessionToken: new () => SessionToken;
  AutocompleteSuggestion: {
    fetchAutocompleteSuggestions(request: {
      input: string; sessionToken: SessionToken; includedRegionCodes: string[]; language: string;
      locationBias?: LatLngLiteral;
    }): Promise<{ suggestions: { placePrediction?: PlacePrediction | null }[] }>;
  };
}

interface GoogleGlobal {
  maps?: { importLibrary(name: string): Promise<Record<string, unknown>> };
}

/** The browser key, or "" when the build has none. */
export function mapsBrowserKey(): string {
  const key = import.meta.env.VITE_GOOGLE_MAPS_BROWSER_KEY;
  return typeof key === "string" ? key.trim() : "";
}

const CALLBACK = "__satioGoogleMapsReady";
let loading: Promise<MapsApi> | null = null;

function googleGlobal(): GoogleGlobal | undefined {
  return (window as unknown as { google?: GoogleGlobal }).google;
}

function injectScript(key: string, language: string): Promise<void> {
  return new Promise((resolve, reject) => {
    if (googleGlobal()?.maps?.importLibrary) {
      resolve();
      return;
    }
    const params = new URLSearchParams({ key, v: "weekly", loading: "async", language, region: "AZ", callback: CALLBACK });
    (window as unknown as Record<string, unknown>)[CALLBACK] = () => resolve();
    const script = document.createElement("script");
    script.src = `https://maps.googleapis.com/maps/api/js?${params.toString()}`;
    script.async = true;
    script.onerror = () => reject(new Error("Google Maps failed to load"));
    document.head.appendChild(script);
  });
}

/**
 * Loads the map, marker and places libraries once per page. Rejects without a key or when the script fails; the
 * next call tries again.
 */
export function loadGoogleMaps(language: string): Promise<MapsApi> {
  const key = mapsBrowserKey();
  if (!key) return Promise.reject(new Error("No Google Maps key"));
  if (!loading) {
    loading = injectScript(key, language)
      .then(async () => {
        const maps = googleGlobal()?.maps;
        if (!maps) throw new Error("Google Maps did not start");
        const [core, marker, places] = await Promise.all([
          maps.importLibrary("maps"), maps.importLibrary("marker"), maps.importLibrary("places"),
        ]);
        return { ...core, ...marker, ...places } as unknown as MapsApi;
      })
      .catch((error: unknown) => {
        loading = null;
        throw error;
      });
  }
  return loading;
}
