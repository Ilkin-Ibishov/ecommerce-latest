import { useCallback, useEffect, useRef, useState, type RefObject } from "react";
import { loadMapLibre, OPENFREEMAP_STYLE_URL, type LibreMap, type LibreMarker, type MapLibreApi } from "@/lib/maps/maplibre-map";
import { cityCenter, isInAzerbaijan, roundCoord, type DeliveryPin } from "@/lib/maps/location";

export type MapStatus = "idle" | "loading" | "ready" | "failed";

/**
 * #595: the MapLibre GL JS map behind MapPinPicker. Loads lazily only once `open` is true, keeps one draggable marker
 * on the pin, adds zoom controls, handles style/tile errors, and enforces Azerbaijan's bounding box on click and drag.
 */
export function useMapPin(options: {
  open: boolean;
  container: RefObject<HTMLDivElement | null>;
  value: DeliveryPin | null;
  city?: string;
  onChange: (pin: DeliveryPin | null) => void;
  onOutside: () => void;
}) {
  const { open, container, value, city } = options;
  const [status, setStatus] = useState<MapStatus>("idle");
  const [api, setApi] = useState<MapLibreApi | null>(null);
  const map = useRef<LibreMap | null>(null);
  const marker = useRef<LibreMarker | null>(null);
  const markerAttached = useRef(false);
  const mounted = useRef(true);
  const pendingZoom = useRef<number | null>(null);
  const latest = useRef(options);
  latest.current = options;

  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);

  const syncMarker = useCallback((point: { lat: number; lng: number } | null) => {
    const m = map.current;
    const mk = marker.current;
    if (!m || !mk) return;
    if (!point) {
      if (markerAttached.current) {
        mk.remove();
        markerAttached.current = false;
      }
      return;
    }
    mk.setLngLat([point.lng, point.lat]);
    if (!markerAttached.current) {
      mk.addTo(m);
      markerAttached.current = true;
    }
  }, []);

  // Load lazily on open. Closing after a failure lets the next open retry.
  useEffect(() => {
    if (!open && status === "failed") { setStatus("idle"); return; }
    if (!open || status !== "idle") return;
    setStatus("loading");
    loadMapLibre().then(
      (loaded) => { if (mounted.current) { setApi(loaded); setStatus("ready"); } },
      () => { if (mounted.current) setStatus("failed"); },
    );
  }, [open, status]);

  // Create the map once MapLibre and the container are mounted.
  useEffect(() => {
    if (!api || !open || !container.current || map.current) return;
    const pin = latest.current.value;
    const start = pin ? { lat: pin.lat, lng: pin.lng } : cityCenter(latest.current.city);
    const initialZoom = pendingZoom.current ?? (pin ? 17 : 12);
    pendingZoom.current = null;

    // #626: a device without WebGL2 makes the constructor throw. Uncaught inside an effect, that took the whole checkout
    // down; show the "map did not load" notice instead and keep search and "my location" working.
    let m: LibreMap;
    try {
      m = new api.Map({
        container: container.current,
        style: OPENFREEMAP_STYLE_URL,
        center: [start.lng, start.lat],
        zoom: initialZoom,
        attributionControl: { compact: true },
      });
      m.addControl(new api.NavigationControl({ showCompass: false }), "top-right");
    } catch {
      setStatus("failed");
      return;
    }

    const mk = new api.Marker({ draggable: true });
    map.current = m;
    marker.current = mk;
    markerAttached.current = false;

    if (pin) syncMarker(start);

    const place = (lat: number, lng: number) => {
      const point = { lat: roundCoord(lat), lng: roundCoord(lng) };
      if (!isInAzerbaijan(point)) {
        syncMarker(latest.current.value);
        latest.current.onOutside();
        return;
      }
      latest.current.onChange({ ...point, source: "pin" });
    };

    m.on("click", (e) => { place(e.lngLat.lat, e.lngLat.lng); });
    m.on("error", () => { setStatus("failed"); });
    mk.on("dragend", () => {
      const p = mk.getLngLat();
      place(p.lat, p.lng);
    });

    return () => {
      syncMarker(null);
      m.remove();
      map.current = null;
      marker.current = null;
    };
  }, [api, open, container, syncMarker]);

  // Follow external value changes (search suggestion, device location, or clear).
  useEffect(() => {
    if (!map.current || !marker.current) return;
    if (!value) {
      syncMarker(null);
      return;
    }
    syncMarker(value);
    const zoom = pendingZoom.current ?? undefined;
    pendingZoom.current = null;
    map.current.flyTo({ center: [value.lng, value.lat], ...(zoom ? { zoom } : {}) });
  }, [value, status, syncMarker]);

  // Recenter when city changes while open and no pin is placed yet.
  useEffect(() => {
    if (!map.current || latest.current.value || !city) return;
    const center = cityCenter(city);
    map.current.flyTo({ center: [center.lng, center.lat], zoom: 12 });
  }, [city]);

  /** Zoom to street level (17) on a point chosen via search or device GPS. */
  const focus = useCallback(() => {
    if (map.current) {
      map.current.setZoom(17);
    } else {
      pendingZoom.current = 17;
    }
  }, []);

  return { status, focus };
}
