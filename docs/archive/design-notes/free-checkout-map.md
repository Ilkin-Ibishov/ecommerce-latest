# Design note: free cardless checkout map pin (#595)

Replaces the Google Maps JavaScript API + Places API (New) checkout map picker from #502 (PR #526) with a cardless,
commercially permitted stack: **MapLibre GL JS** + **OpenFreeMap** vector tiles, **Geoapify** address search and
reverse geocoding, and a one-tap device-location flow directly under the checkout address field.

Status: **Draft — awaiting owner review before implementation.**

## 1. Context

During Google Cloud billing setup from Azerbaijan, activating self-serve billing requires a mandatory one-time US\$30
prepayment deposit across existing and new Google accounts. That blocks a zero-cost launch.

Unchanged by this phase:
- Database schema and migrations (`delivery_lat`, `delivery_lng`, `address_source`, `place_id`, Azerbaijan bounding-box CHECK).
- Backend order creation API and OpenAPI contract (`delivery_location`).
- Admin and courier navigation links (`artifacts/store/src/lib/maps/map-links.ts` — Google Maps, Waze, Yandex Maps,
  Apple Maps URLs require no API key).

## 2. Decisions

### 2.1 Geocoder: Geoapify (vs TomTom Search)

| Criterion | **Geoapify (chosen)** | TomTom Search |
| --- | --- | --- |
| Credit card required | No | No |
| Commercial use | Permitted (`Powered by Geoapify` + OSM attribution) | Permitted |
| Free quota | **3,000 credits/day (~90,000/month)**, 5 RPS | ~20,000 requests/month (shared pool) |
| Behavior at quota limit | Stops with no charge | Returns `429` with no charge |
| Key restriction | HTTP referrer / IP | HTTP referrer |
| Data alignment | **Same OpenStreetMap base** as OpenFreeMap tiles | Proprietary commercial index |
| Storage rights | OSM/ODbL-friendly for stored coordinates/addresses | Stricter caching/storage terms |

**Why Geoapify:**
- Tiles (OpenFreeMap) and search/reverse-geocode share the same OpenStreetMap data, so searched names match the map.
- ~4.5× higher free quota matters because all multi-tenant stores share one platform key (`VITE_MAP_SEARCH_KEY`).
- Zero-charge guarantee: no card is attached, and if quota runs out or the key is unset, only search/reverse-geocode
  degrades; the map, manual pin drag, and device GPS keep working.

**Known trade-off:** OSM house-number coverage in newer Baku suburbs and *qəsəbə* settlements can be incomplete, and
transliteration aliases vary. This is acceptable because the text address remains required, device GPS + zoom 17 +
manual pin drag always work, and the geocoder client is isolated in one small module so swapping to TomTom later is a
single-file change.

### 2.2 Google adapter (`artifacts/store/src/lib/maps/google-maps.ts`): remove cleanly

Remove `google-maps.ts` and `google-maps-loader.test.ts` rather than keeping an unused fallback adapter.

**Trade-off:** Keeping both adapters would require maintaining two map engines, two type surfaces, and dead Google
origins (`maps.googleapis.com`, `maps.gstatic.com`, `places.googleapis.com`) in both CSP files for a billing path that
was never enabled. Removing it keeps the code and CSP minimal; PR #526 remains in git history if ever needed.

### 2.3 Dependency and bundle size (`maplibre-gl`)

- Pin `maplibre-gl` to **`6.23.0`** (published `2026-12-18T22:12:19Z`, safely older than `minimumReleaseAge: 1440` in
  `pnpm-workspace.yaml`; do **not** modify `minimumReleaseAge`). Do not pick `6.23.1` (`2026-12-21T21:33:21Z`), which
  is under the 24-hour guard at the time of writing.
- Load via dynamic `import("maplibre-gl")` (and its CSS) only when the customer opens the map or taps device location,
  so initial checkout bundle pays 0 KB.

### 2.4 Backend `resolveLocationLink`: keep out of scope

`artifacts/api-server/src/lib/location-link.ts` is currently wired only to the authenticated admin route
(`routes/admin/location-link.ts`) and performs outbound HTTP fetches to follow `maps.app.goo.gl` redirects. Exposing it
to public checkout expands both scope and SSRF/rate-limit surface. Defer to a separate task if requested later.

## 3. Ordinary flow and edge-case interactions

### 3.1 Always-visible entry controls (replaces `!mapsBrowserKey()`)

Currently `MapPinPicker.tsx` returns `null` when `VITE_GOOGLE_MAPS_BROWSER_KEY` is unset. With OpenFreeMap needing no
key:
- When `!isPickup`, checkout always shows both buttons side by side under the address input:
  - `"Xəritədə qeyd et"` (`Delivery.mapOpen`, or `Delivery.mapChange` when a pin is set)
  - `"Mənim yerim"` (`Delivery.mapMyLocation`)
- Only `MapPlaceSearch` is gated on `VITE_MAP_SEARCH_KEY` being set.

### 3.2 One-tap device location

1. Never auto-invoke `navigator.geolocation` on page load (blocked/dismissed in iOS Safari, Chrome, and Instagram /
   WhatsApp in-app browsers; wrong for gift/other-address orders).
2. On click of `"Mənim yerim"`:
   - Call `navigator.geolocation.getCurrentPosition` with `{ enableHighAccuracy: true, timeout: 10000, maximumAge: 60000 }`.
   - Validate with `isInAzerbaijan` and round with `roundCoord` (6 decimals). If outside, show `Delivery.mapOutside` and
     do not set the pin.
   - Set pin with `source: "pin"`, **automatically open the mini-map zoomed to level 17** so the customer can visually
     verify or nudge indoor GPS drift (30–150 m).
   - If `VITE_MAP_SEARCH_KEY` is set and the customer's text address is blank, call Geoapify reverse geocoding and pass
     the formatted address to `onAddressSuggested`. Failures are ignored silently.
   - On permission denial or geolocation error, show `Delivery.mapLocationDenied` and allow manual pin or text-only
     checkout without blocking.

### 3.3 Interaction with `CheckoutPage.tsx` address `onChange`

Currently `CheckoutPage.tsx` calls `setPin(null)` on every keystroke in the delivery address input (`onChange`), and
when `city` changes (`onCityChange`).

**Interaction caught:** If a customer taps `"Mənim yerim"`, gets a pin + auto-filled street address, and then appends
`"blok 2, mənzil 14"` in the address input, the existing `onChange` handler would silently wipe the pin.

**Rule for this phase:**
- Keep `setPin(null)` in `onCityChange` (city changed).
- In the address input `onChange`, call `setPin(null)` only when the trimmed address becomes **empty** (`""`). Editing
  or appending details keeps the pin.
- Pass `city` from `CheckoutPage.tsx` to `MapPinPicker` so the initial map view centers on the chosen delivery city
  (small static AZ city-center lookup table in `artifacts/store/src/lib/maps/location.ts`, falling back to
  `DEFAULT_MAP_CENTER` central Baku `40.4093, 49.8671`).

### 3.4 Geocoder client (`artifacts/store/src/lib/maps/geoapify.ts`)

- Reads optional `import.meta.env.VITE_MAP_SEARCH_KEY`.
- Autocomplete: `GET https://api.geoapify.com/v1/geocode/autocomplete` with `text`, `filter=countrycode:az`, `lang`
  (`az`/`ru`/`en`), `limit=5`, `bias=proximity:<lng>,<lat>` (from city center or `DEFAULT_MAP_CENTER`), `apiKey`.
- Reverse geocode: `GET https://api.geoapify.com/v1/geocode/reverse` with `lat`, `lon`, `lang`, `apiKey`.
- Debounced 350 ms, minimum 3 characters, stale-request guard, `source: "autocomplete"` and `placeId` mapped from
  Geoapify `place_id` (only when `place_id` is present and valid).
- Any non-OK status (including `429` quota exhaustion), network error, or missing key hides/skips search results without
  blocking map rendering, dragging, or checkout.

### 3.5 CSP and headers sync

Update **both** `cloudflare/worker.ts` and `artifacts/store/public/_headers` identically:
- `connect-src`: add `https://tiles.openfreemap.org` and `https://api.geoapify.com`; remove `https://maps.googleapis.com`,
  `https://places.googleapis.com`, `https://maps.gstatic.com`.
- `script-src`: remove `https://maps.googleapis.com` and `https://maps.gstatic.com`.
- Keep `worker-src 'self' blob:` (needed by MapLibre web workers) and `Permissions-Policy: geolocation=(self)`.

### 3.6 Attribution

- MapLibre control renders required `© OpenFreeMap © OpenStreetMap` attribution (via OpenFreeMap style + MapLibre
  `attributionControl`).
- When `MapPlaceSearch` is rendered (key configured), show compact `"Powered by Geoapify"` attribution text/link below
  the search input per Geoapify free-tier terms.

## 4. Planned file changes

- `artifacts/store/package.json` + `pnpm-lock.yaml`: add `maplibre-gl@6.23.0`.
- `artifacts/store/src/lib/maps/location.ts`: add `cityCenter(city)` helper (AZ city centers, Baku fallback).
- `artifacts/store/src/lib/maps/geoapify.ts` (new, <120 lines): Geoapify autocomplete & reverse-geocode `fetch` client.
- `artifacts/store/src/lib/maps/maplibre-map.ts` (new, <100 lines): lazy `import("maplibre-gl")` loader + OpenFreeMap
  style URL constant (`https://tiles.openfreemap.org/styles/liberty`).
- Remove `artifacts/store/src/lib/maps/google-maps.ts` and `artifacts/store/src/__tests__/google-maps-loader.test.ts`.
- `artifacts/store/src/components/delivery/useMapPin.ts`: MapLibre GL map + single draggable marker, click/drag
  handlers, `isInAzerbaijan` revert, `focus()` zooms to 17, city-center start.
- `artifacts/store/src/components/delivery/MapPlaceSearch.tsx`: Geoapify autocomplete input with `"Powered by Geoapify"`
  attribution, graceful no-key / error fallback.
- `artifacts/store/src/components/delivery/MapPinPicker.tsx`: always show `"Xəritədə qeyd et"` + `"Mənim yerim"`
  alongside each other; one-tap GPS opens map zoomed to 17 and reverse-geocodes empty address.
- `artifacts/store/src/pages/storefront/CheckoutPage.tsx`: pass `city={city}` to `MapPinPicker`; clear pin in address
  `onChange` only when trimmed address becomes empty.
- `cloudflare/worker.ts` & `artifacts/store/public/_headers`: CSP sync (§3.5).
- `artifacts/store/src/lib/i18n/messages/{az,en,ru}/delivery.ts`: add any needed attribution/UI keys per `locale-key-add`.
- Tests: update `artifacts/store/src/__tests__/map-pin-ui.test.ts`; add `artifacts/store/src/__tests__/geoapify.test.ts`.
- Docs: replace `docs/knowledgebase/google-maps.md` with `docs/knowledgebase/delivery-map.md`, update
  `docs/knowledgebase/test-deployment.md` and `docs/knowledgebase/README.md`, run `pnpm run docs:index`.

## 5. Verification plan

- `pnpm run typecheck`
- `pnpm test:unit` (offline: `store-unit` + `env-validation`)
- `pnpm run audit:invariants`
- `pnpm run docs:index` + `pnpm run docs:size`
- Manual check on desktop & mobile viewport (no CSP/console errors, lazy chunk only loaded on open/locate).
