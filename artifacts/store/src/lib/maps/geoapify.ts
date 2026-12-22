// #595 (docs/design-notes/free-checkout-map.md §2.1, §3.4): lightweight Geoapify autocomplete & reverse-geocode client.
// Optional VITE_MAP_SEARCH_KEY (no payment card, HTTP-referrer restricted, AZ filter). Without a key or on any error
// (including HTTP 429 quota exhaustion), search simply returns [] and reverse-geocode returns null.

import { DEFAULT_MAP_CENTER, isInAzerbaijan, roundCoord, type LatLngPoint } from "./location";

const GEOAPIFY_BASE = "https://api.geoapify.com/v1/geocode";

export interface PlaceSuggestion {
  placeId: string;
  label: string;
  address: string;
  lat: number;
  lng: number;
}

interface GeoapifyResult {
  place_id?: unknown;
  formatted?: unknown;
  address_line1?: unknown;
  address_line2?: unknown;
  lat?: unknown;
  lon?: unknown;
}

interface GeoapifyResponse {
  results?: GeoapifyResult[];
}

/** The Geoapify browser key, or "" when the build has none. */
export function mapSearchKey(): string {
  const key = import.meta.env.VITE_MAP_SEARCH_KEY;
  return typeof key === "string" ? key.trim() : "";
}

function text(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function formatAddress(item: GeoapifyResult): string {
  const formatted = text(item.formatted);
  if (formatted) return formatted;
  return [text(item.address_line1), text(item.address_line2)].filter(Boolean).join(", ");
}

/** Autocomplete Azerbaijan addresses via Geoapify. Returns [] when unconfigured or on failure. */
export async function searchPlaces(options: {
  query: string;
  language: string;
  bias?: LatLngPoint;
  fetchImpl?: typeof fetch;
  signal?: AbortSignal;
}): Promise<PlaceSuggestion[]> {
  const apiKey = mapSearchKey();
  const query = options.query.trim();
  if (!apiKey || query.length < 3) return [];

  const bias = options.bias ?? DEFAULT_MAP_CENTER;
  const params = new URLSearchParams({
    text: query,
    filter: "countrycode:az",
    lang: options.language,
    limit: "5",
    bias: `proximity:${bias.lng},${bias.lat}`,
    format: "json",
    apiKey,
  });

  try {
    const res = await (options.fetchImpl ?? fetch)(`${GEOAPIFY_BASE}/autocomplete?${params.toString()}`, {
      signal: options.signal,
    });
    if (!res.ok) return [];
    const data = (await res.json()) as GeoapifyResponse;
    if (!Array.isArray(data.results)) return [];

    const suggestions: PlaceSuggestion[] = [];
    for (const item of data.results) {
      if (typeof item.lat !== "number" || typeof item.lon !== "number") continue;
      if (!Number.isFinite(item.lat) || !Number.isFinite(item.lon)) continue;
      const point = { lat: roundCoord(item.lat), lng: roundCoord(item.lon) };
      if (!isInAzerbaijan(point)) continue;
      const address = formatAddress(item);
      if (!address) continue;
      const placeId = text(item.place_id) || `${point.lat},${point.lng}`;
      suggestions.push({ placeId, label: address, address, lat: point.lat, lng: point.lng });
      if (suggestions.length >= 5) break;
    }
    return suggestions;
  } catch {
    return [];
  }
}

/** Reverse-geocode coordinates in Azerbaijan via Geoapify. Returns null when unconfigured or on failure. */
export async function reverseGeocode(options: {
  lat: number;
  lng: number;
  language: string;
  fetchImpl?: typeof fetch;
  signal?: AbortSignal;
}): Promise<string | null> {
  const apiKey = mapSearchKey();
  if (!apiKey || !isInAzerbaijan({ lat: options.lat, lng: options.lng })) return null;

  const params = new URLSearchParams({
    lat: String(roundCoord(options.lat)),
    lon: String(roundCoord(options.lng)),
    lang: options.language,
    format: "json",
    apiKey,
  });

  try {
    const res = await (options.fetchImpl ?? fetch)(`${GEOAPIFY_BASE}/reverse?${params.toString()}`, {
      signal: options.signal,
    });
    if (!res.ok) return null;
    const data = (await res.json()) as GeoapifyResponse;
    const first = Array.isArray(data.results) ? data.results[0] : undefined;
    if (!first) return null;
    const address = formatAddress(first);
    return address || null;
  } catch {
    return null;
  }
}
