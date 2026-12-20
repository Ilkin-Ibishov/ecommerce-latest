// #503 (spec 9.2, FR-19): links that open an address in a map app. With the customer's pin every link uses the exact
// point; without one they search the text address, as before.

export interface MapPoint {
  lat: number;
  lng: number;
}

export interface MapTarget {
  id: "google" | "waze" | "yandex" | "apple" | "geo";
  label: string;
  href: string;
  external: boolean;
}

/** The order's pin, or null when it has none (or the numbers are not usable). */
export function orderPoint(row: { delivery_lat?: number | string | null; delivery_lng?: number | string | null }): MapPoint | null {
  if (row.delivery_lat === null || row.delivery_lat === undefined || row.delivery_lng === null || row.delivery_lng === undefined) {
    return null;
  }
  const lat = Number(row.delivery_lat);
  const lng = Number(row.delivery_lng);
  return Number.isFinite(lat) && Number.isFinite(lng) ? { lat, lng } : null;
}

const pair = (p: MapPoint) => `${p.lat},${p.lng}`;

export function buildMapTargets(address: string, point: MapPoint | null, otherLabel: string): MapTarget[] {
  const q = encodeURIComponent(address);
  if (point) {
    const ll = pair(point);
    // Parentheses end the label in a geo: link, so they are escaped too.
    const label = encodeURIComponent(address || ll).replace(/\(/g, "%28").replace(/\)/g, "%29");
    return [
      { id: "google", label: "Google Maps", href: `https://www.google.com/maps/search/?api=1&query=${ll}`, external: true },
      { id: "waze", label: "Waze", href: `https://waze.com/ul?ll=${ll}&navigate=yes`, external: true },
      // Yandex puts the longitude first.
      { id: "yandex", label: "Yandex Maps", href: `https://yandex.com/maps/?pt=${point.lng},${point.lat}&z=17&l=map`, external: true },
      { id: "apple", label: "Apple Maps", href: `https://maps.apple.com/?ll=${ll}&q=${label}`, external: true },
      { id: "geo", label: otherLabel, href: `geo:${ll}?q=${ll}(${label})`, external: false },
    ];
  }
  return [
    { id: "google", label: "Google Maps", href: `https://www.google.com/maps/search/?api=1&query=${q}`, external: true },
    { id: "waze", label: "Waze", href: `https://waze.com/ul?q=${q}&navigate=yes`, external: true },
    { id: "yandex", label: "Yandex Maps", href: `https://yandex.com/maps/?text=${q}`, external: true },
    { id: "apple", label: "Apple Maps", href: `https://maps.apple.com/?q=${q}`, external: true },
    { id: "geo", label: otherLabel, href: `geo:0,0?q=${q}`, external: false },
  ];
}

/** Google Maps in directions mode, to the pin or to the text address. */
export function directionsUrl(address: string, point: MapPoint | null): string {
  const destination = point ? pair(point) : encodeURIComponent(address);
  return `https://www.google.com/maps/dir/?api=1&destination=${destination}&travelmode=driving`;
}

/** Google Maps on the pin or the text address, for the admin order page. */
export function googleMapsUrl(address: string, point: MapPoint | null): string {
  return `https://www.google.com/maps/search/?api=1&query=${point ? pair(point) : encodeURIComponent(address)}`;
}
