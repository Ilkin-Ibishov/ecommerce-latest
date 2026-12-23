// #595 (docs/design-notes/free-checkout-map.md §2.3): lazy-loads MapLibre GL JS + OpenFreeMap vector tiles.
// Checkout pays 0 KB until the customer opens the map or taps device location.

export const OPENFREEMAP_STYLE_URL = "https://tiles.openfreemap.org/styles/liberty";

export interface LibreLngLat {
  lat: number;
  lng: number;
}

export interface LibreMap {
  on(event: "click", handler: (e: { lngLat: LibreLngLat }) => void): void;
  on(event: "error", handler: (e?: { error?: unknown }) => void): void;
  addControl(control: unknown, position?: "top-left" | "top-right" | "bottom-left" | "bottom-right"): void;
  flyTo(options: { center: [number, number]; zoom?: number }): void;
  setZoom(zoom: number): void;
  remove(): void;
}

export interface LibreMarker {
  setLngLat(point: [number, number]): this;
  getLngLat(): LibreLngLat;
  addTo(map: LibreMap): this;
  remove(): void;
  on(event: "dragend", handler: () => void): void;
}

export interface MapLibreApi {
  Map: new (options: {
    container: HTMLElement;
    style: string;
    center: [number, number];
    zoom: number;
    attributionControl?: { compact?: boolean };
  }) => LibreMap;
  Marker: new (options?: { draggable?: boolean }) => LibreMarker;
  NavigationControl: new (options?: { showCompass?: boolean }) => unknown;
  setWorkerUrl?: (value: string) => void;
}

let loading: Promise<MapLibreApi> | null = null;

/** Loads MapLibre GL JS, its stylesheet, and its bundled worker URL once per page. Clears the cache on failure so reopening retries. */
export function loadMapLibre(): Promise<MapLibreApi> {
  if (!loading) {
    loading = Promise.all([
      import("maplibre-gl/dist/maplibre-gl.css"),
      import("maplibre-gl"),
      import("maplibre-gl/dist/maplibre-gl-worker.mjs?url"),
    ])
      .then(([, mod, workerMod]) => {
        const api = mod as unknown as MapLibreApi;
        if (!api?.Map || !api?.Marker) throw new Error("MapLibre failed to initialize");
        if (workerMod?.default && api.setWorkerUrl) {
          api.setWorkerUrl(workerMod.default);
        }
        return api;
      })
      .catch((error: unknown) => {
        loading = null;
        throw error;
      });
  }
  return loading;
}
