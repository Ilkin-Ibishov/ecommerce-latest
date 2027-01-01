/** Azerbaijan delivery bounding box and coordinate rounding shared by API and storefront (#502, #505). */

export interface GeoPoint {
  lat: number;
  lng: number;
}

export const AZ_BOUNDS = { minLat: 38.3, maxLat: 41.95, minLng: 44.7, maxLng: 50.9 } as const;

export function isInAzerbaijan(point: GeoPoint): boolean {
  return (
    point.lat >= AZ_BOUNDS.minLat &&
    point.lat <= AZ_BOUNDS.maxLat &&
    point.lng >= AZ_BOUNDS.minLng &&
    point.lng <= AZ_BOUNDS.maxLng
  );
}

/** Six decimal places (~10 cm), matching the database column precision. */
export function roundCoord(value: number): number {
  return Math.round(value * 1e6) / 1e6;
}
