// #505 (spec 12.2, FR-23, E-20): staff paste what a customer sent on WhatsApp, a Google Maps link or "lat, lng", and
// get the map pin. A short link (maps.app.goo.gl, goo.gl/maps) is followed hop by hop, only while every hop stays on a
// Google domain, so the server never fetches an address someone else chose. Nothing is stored here.

export interface Point {
  lat: number;
  lng: number;
}
export type LocationLinkError = "unknown_format" | "not_google" | "outside_azerbaijan" | "unreachable";
export type LocationLinkResult = { ok: true; point: Point } | { ok: false; error: LocationLinkError };

const AZ = { minLat: 38.3, maxLat: 41.95, minLng: 44.7, maxLng: 50.9 };
const MAX_HOPS = 5;
const TIMEOUT_MS = 5000;
const NUM = String.raw`(-?\d{1,3}(?:\.\d+)?)`;
const PAIR = new RegExp(String.raw`^\s*(?:loc:)?\s*${NUM}\s*,\s*${NUM}\s*$`);

const round6 = (n: number) => Math.round(n * 1e6) / 1e6;

function point(lat: string, lng: string): Point | null {
  const p = { lat: round6(Number(lat)), lng: round6(Number(lng)) };
  if (!Number.isFinite(p.lat) || !Number.isFinite(p.lng) || Math.abs(p.lat) > 90 || Math.abs(p.lng) > 180) return null;
  return p;
}

/** maps.app.goo.gl and goo.gl/maps short links, which only Google can expand. */
export function isShortLink(url: URL): boolean {
  return url.hostname === "maps.app.goo.gl" || (url.hostname === "goo.gl" && url.pathname.startsWith("/maps"));
}

/** google.com, google.az and the like, with or without www. or maps., plus Google's short link hosts. */
export function isGoogleHost(host: string): boolean {
  const h = host.toLowerCase();
  if (h === "maps.app.goo.gl" || h === "goo.gl") return true;
  return /^(?:(?:www|maps)\.)?google\.(?:com|az|ru|com\.tr|co\.uk|de)$/.test(h);
}

/** The point in a Google Maps URL, or null when it carries none. */
export function pointInGoogleUrl(url: URL): Point | null {
  let decoded = url.pathname + url.hash;
  try {
    decoded = decodeURIComponent(decoded);
  } catch {
    // A broken escape: read the raw text.
  }
  // A place page's own point (!3d lat !4d lng) is more exact than the view centre (@lat,lng).
  const place = new RegExp(String.raw`!3d${NUM}!4d${NUM}`).exec(decoded);
  if (place) return point(place[1]!, place[2]!);
  for (const key of ["q", "query", "ll", "destination", "daddr", "center", "sll"]) {
    const value = url.searchParams.get(key);
    const m = value ? PAIR.exec(value.replace(/\+/g, " ")) : null;
    if (m) return point(m[1]!, m[2]!);
  }
  const at = new RegExp(String.raw`@${NUM},${NUM}`).exec(decoded);
  if (at) return point(at[1]!, at[2]!);
  const inPath = new RegExp(String.raw`/maps/(?:search|place|dir/[^/]*)/${NUM},\s*\+?${NUM}`).exec(decoded.replace(/\+/g, " "));
  if (inPath) return point(inPath[1]!, inPath[2]!);
  return null;
}

function inAzerbaijan(p: Point): boolean {
  return p.lat >= AZ.minLat && p.lat <= AZ.maxLat && p.lng >= AZ.minLng && p.lng <= AZ.maxLng;
}

function done(p: Point | null): LocationLinkResult {
  if (!p) return { ok: false, error: "unknown_format" };
  return inAzerbaijan(p) ? { ok: true, point: p } : { ok: false, error: "outside_azerbaijan" };
}

/** The first URL in the text (WhatsApp adds words around the link), or null. */
function firstUrl(text: string): URL | null {
  const m = /https?:\/\/\S+/i.exec(text);
  if (!m) return null;
  try {
    return new URL(m[0].replace(/[),.]+$/, ""));
  } catch {
    return null;
  }
}

type FetchLike = (url: string, init: { method: string; redirect: "manual"; signal: AbortSignal }) => Promise<{
  status: number;
  headers: { get(name: string): string | null };
  body?: { cancel(): Promise<void> } | null;
}>;

/** Follows a short link's redirects while they stay on Google, until a URL with a point appears. */
async function expand(start: URL, fetchFn: FetchLike): Promise<LocationLinkResult> {
  let url = start;
  for (let hop = 0; hop < MAX_HOPS; hop++) {
    let res;
    try {
      res = await fetchFn(url.toString(), { method: "GET", redirect: "manual", signal: AbortSignal.timeout(TIMEOUT_MS) });
    } catch {
      return { ok: false, error: "unreachable" };
    }
    // Only the redirect matters; let the socket go.
    void res.body?.cancel().catch(() => {});
    if (res.status >= 500) return { ok: false, error: "unreachable" };
    const location = res.status >= 300 && res.status < 400 ? res.headers.get("location") : null;
    // A Google page with no further redirect and no point (a place found by name) cannot be read.
    if (!location) return { ok: false, error: "unknown_format" };
    let next: URL;
    try {
      next = new URL(location, url);
    } catch {
      return { ok: false, error: "unknown_format" };
    }
    if (next.hostname === "consent.google.com") {
      // The cookie consent page carries the real address in "continue"; read it without opening the page.
      const cont = next.searchParams.get("continue");
      try {
        if (cont) next = new URL(cont);
      } catch {
        return { ok: false, error: "unknown_format" };
      }
    }
    if (next.protocol !== "https:" || !isGoogleHost(next.hostname)) return { ok: false, error: "not_google" };
    const p = pointInGoogleUrl(next);
    if (p) return done(p);
    url = next;
  }
  return { ok: false, error: "unknown_format" };
}

/** Reads the pin from pasted text: "lat, lng", a Google Maps link, or a Google short link. */
export async function resolveLocationLink(text: string, fetchFn: FetchLike = fetch): Promise<LocationLinkResult> {
  const pair = PAIR.exec(text);
  if (pair) return done(point(pair[1]!, pair[2]!));
  const url = firstUrl(text);
  if (!url) return { ok: false, error: "unknown_format" };
  if (url.protocol !== "https:" && url.protocol !== "http:") return { ok: false, error: "unknown_format" };
  if (!isGoogleHost(url.hostname)) return { ok: false, error: "not_google" };
  if (isShortLink(url)) {
    if (url.protocol !== "https:") url.protocol = "https:";
    return expand(url, fetchFn);
  }
  return done(pointInGoogleUrl(url));
}
