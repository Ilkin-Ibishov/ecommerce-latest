// #502 (spec FR-17, 9.3): the delivery pin. The database keeps a pin only inside Azerbaijan's box, so the store checks
// the same box first and tells the customer instead of failing at checkout.

export interface DeliveryPin {
  lat: number;
  lng: number;
  /** autocomplete: a picked Google suggestion; pin: placed, moved or "my location". */
  source: "autocomplete" | "pin";
  placeId?: string;
}

export const AZ_BOUNDS = { minLat: 38.3, maxLat: 41.95, minLng: 44.7, maxLng: 50.9 } as const;

/** Where the map opens when there is no pin yet: central Baku. */
export const DEFAULT_MAP_CENTER = { lat: 40.4093, lng: 49.8671 } as const;

export function isInAzerbaijan(point: { lat: number; lng: number }): boolean {
  return point.lat >= AZ_BOUNDS.minLat && point.lat <= AZ_BOUNDS.maxLat
    && point.lng >= AZ_BOUNDS.minLng && point.lng <= AZ_BOUNDS.maxLng;
}

/** Six decimal places (about 10 cm), as the database keeps it. */
export function roundCoord(value: number): number {
  return Math.round(value * 1e6) / 1e6;
}

/** The order's delivery_location field, or undefined without a pin. */
export function deliveryLocationBody(pin: DeliveryPin | null):
  { lat: number; lng: number; source: DeliveryPin["source"]; place_id?: string } | undefined {
  if (!pin || !isInAzerbaijan(pin)) return undefined;
  return {
    lat: roundCoord(pin.lat),
    lng: roundCoord(pin.lng),
    source: pin.source,
    ...(pin.source === "autocomplete" && pin.placeId ? { place_id: pin.placeId } : {}),
  };
}
