import { useEffect, useRef, useState, type RefObject } from "react";
import { loadGoogleMaps, type GoogleMap, type GoogleMarker, type MapsApi } from "@/lib/maps/google-maps";
import { DEFAULT_MAP_CENTER, isInAzerbaijan, roundCoord, type DeliveryPin } from "@/lib/maps/location";

export type MapStatus = "idle" | "loading" | "ready" | "failed";

/**
 * #502: the map behind MapPinPicker. It loads only once `open` is true (so a customer who never opens the map costs
 * nothing), puts one draggable marker on the pin, and turns a click or a drag into a "pin" source. A point outside
 * Azerbaijan is refused through `onOutside` and the marker goes back.
 */
export function useMapPin(options: {
  open: boolean;
  container: RefObject<HTMLDivElement | null>;
  value: DeliveryPin | null;
  onChange: (pin: DeliveryPin | null) => void;
  onOutside: () => void;
  language: string;
}) {
  const { open, container, value, language } = options;
  const [status, setStatus] = useState<MapStatus>("idle");
  const [api, setApi] = useState<MapsApi | null>(null);
  const map = useRef<GoogleMap | null>(null);
  const marker = useRef<GoogleMarker | null>(null);
  const latest = useRef(options);
  latest.current = options;

  // Load on open. After a failure, closing the panel lets the next opening try again.
  useEffect(() => {
    if (!open && status === "failed") { setStatus("idle"); return; }
    if (!open || status !== "idle") return;
    setStatus("loading");
    loadGoogleMaps(language).then(
      (loaded) => { setApi(loaded); setStatus("ready"); },
      () => setStatus("failed"),
    );
  }, [open, status, language]);

  // Create the map once the API and the container are there.
  useEffect(() => {
    if (!api || !open || !container.current || map.current) return;
    const pin = latest.current.value;
    // Google refuses extra keys in a LatLngLiteral, so pass only the point.
    const start = pin ? { lat: pin.lat, lng: pin.lng } : { lat: DEFAULT_MAP_CENTER.lat, lng: DEFAULT_MAP_CENTER.lng };
    const m = new api.Map(container.current, {
      center: start, zoom: pin ? 17 : 12, disableDefaultUI: true, zoomControl: true,
      gestureHandling: "greedy", clickableIcons: false,
    });
    const mk = new api.Marker({ map: m, draggable: true, ...(pin ? { position: start } : {}) });
    const place = (lat: number, lng: number) => {
      const point = { lat: roundCoord(lat), lng: roundCoord(lng) };
      if (!isInAzerbaijan(point)) {
        mk.setPosition(latest.current.value ? { lat: latest.current.value.lat, lng: latest.current.value.lng } : null);
        latest.current.onOutside();
        return;
      }
      latest.current.onChange({ ...point, source: "pin" });
    };
    const listeners = [
      m.addListener("click", (e) => { if (e.latLng) place(e.latLng.lat(), e.latLng.lng()); }),
      mk.addListener("dragend", () => { const p = mk.getPosition(); if (p) place(p.lat(), p.lng()); }),
    ];
    map.current = m;
    marker.current = mk;
    return () => {
      listeners.forEach((l) => l.remove());
      map.current = null;
      marker.current = null;
    };
  }, [api, open, container]);

  // Follow the value: a picked suggestion, "my location" or a cleared pin.
  useEffect(() => {
    if (!map.current || !marker.current) return;
    if (!value) { marker.current.setPosition(null); return; }
    const point = { lat: value.lat, lng: value.lng };
    marker.current.setPosition(point);
    map.current.panTo(point);
  }, [value, status]);

  /** Zoom in on a point the customer chose outside the map (a suggestion or their location). */
  const focus = () => map.current?.setZoom(17);

  return { status, api, focus };
}
