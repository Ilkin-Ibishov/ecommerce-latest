// #502 / #595: the delivery pin. The database keeps a pin only inside Azerbaijan's box, so the store checks
// the same box first and tells the customer instead of failing at checkout.

export interface LatLngPoint {
  lat: number;
  lng: number;
}

export interface DeliveryPin {
  lat: number;
  lng: number;
  /** autocomplete: a picked search suggestion; pin: placed, moved or "my location". */
  source: "autocomplete" | "pin";
  placeId?: string;
}

export const AZ_BOUNDS = { minLat: 38.3, maxLat: 41.95, minLng: 44.7, maxLng: 50.9 } as const;

/** Where the map opens when there is no pin or mapped city yet: central Baku. */
export const DEFAULT_MAP_CENTER: LatLngPoint = { lat: 40.4093, lng: 49.8671 };

const AZ_CITY_CENTERS: Record<string, LatLngPoint> = {
  baki: { lat: 40.4093, lng: 49.8671 },
  baku: { lat: 40.4093, lng: 49.8671 },
  баку: { lat: 40.4093, lng: 49.8671 },
  sumqayit: { lat: 40.5897, lng: 49.6686 },
  sumgayit: { lat: 40.5897, lng: 49.6686 },
  сумгайыт: { lat: 40.5897, lng: 49.6686 },
  xirdalan: { lat: 40.4481, lng: 49.755 },
  khirdalan: { lat: 40.4481, lng: 49.755 },
  хырдалан: { lat: 40.4481, lng: 49.755 },
  abseron: { lat: 40.453, lng: 49.735 },
  absheron: { lat: 40.453, lng: 49.735 },
  gence: { lat: 40.6828, lng: 46.3606 },
  ganja: { lat: 40.6828, lng: 46.3606 },
  гянджа: { lat: 40.6828, lng: 46.3606 },
  mingecevir: { lat: 40.7639, lng: 47.0595 },
  mingachevir: { lat: 40.7639, lng: 47.0595 },
  мингечевир: { lat: 40.7639, lng: 47.0595 },
  sirvan: { lat: 39.9378, lng: 48.929 },
  shirvan: { lat: 39.9378, lng: 48.929 },
  naxcivan: { lat: 39.2089, lng: 45.4122 },
  nakhchivan: { lat: 39.2089, lng: 45.4122 },
  нахчыван: { lat: 39.2089, lng: 45.4122 },
  lenkeran: { lat: 38.7543, lng: 48.8506 },
  lankaran: { lat: 38.7543, lng: 48.8506 },
  seki: { lat: 41.1919, lng: 47.1706 },
  sheki: { lat: 41.1919, lng: 47.1706 },
  quba: { lat: 41.3611, lng: 48.5134 },
  qebele: { lat: 40.9814, lng: 47.8458 },
  gabala: { lat: 40.9814, lng: 47.8458 },
  samaxi: { lat: 40.6314, lng: 48.6414 },
  shamakhi: { lat: 40.6314, lng: 48.6414 },
  zaqatala: { lat: 41.6316, lng: 46.6448 },
  berde: { lat: 40.3758, lng: 47.1262 },
  barda: { lat: 40.3758, lng: 47.1262 },
  yevlax: { lat: 40.6183, lng: 47.1501 },
  yevlakh: { lat: 40.6183, lng: 47.1501 },
  xacmaz: { lat: 41.4635, lng: 48.806 },
  khachmaz: { lat: 41.4635, lng: 48.806 },
  masalli: { lat: 39.0353, lng: 48.6654 },
  celilabad: { lat: 39.2096, lng: 48.4919 },
  astara: { lat: 38.456, lng: 48.875 },
  sabirabad: { lat: 40.0087, lng: 48.477 },
  imisli: { lat: 39.8709, lng: 48.0599 },
  agcabedi: { lat: 40.0502, lng: 47.4594 },
};

function normalizeCityKey(name: string): string {
  return name
    .trim()
    .toLowerCase()
    .replaceAll("ə", "e")
    .replaceAll("ı", "i")
    .replaceAll("ö", "o")
    .replaceAll("ü", "u")
    .replaceAll("ş", "s")
    .replaceAll("ç", "c")
    .replaceAll("ğ", "g");
}

/** Initial map center for the selected delivery city, falling back to central Baku. */
export function cityCenter(city?: string | null): LatLngPoint {
  if (!city) return DEFAULT_MAP_CENTER;
  return AZ_CITY_CENTERS[normalizeCityKey(city)] ?? DEFAULT_MAP_CENTER;
}

export function isInAzerbaijan(point: LatLngPoint): boolean {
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
