# Delivery map (checkout pin, #595)

Checkout shows an optional map so the customer pins the delivery point, plus a one-tap `"Mənim yerim"` button beside
`"Xəritədə qeyd et"`. The text address stays required, so checkout works even if map tiles or search are unavailable.

Replaced Google Maps (#502) to remove the mandatory US\$30 Google Cloud billing prepayment required in Azerbaijan.

## Stack (zero credit card, commercial use allowed)
- **Tiles & rendering:** `maplibre-gl` (lazy-loaded on demand via `import("maplibre-gl")`) + OpenFreeMap vector tiles
  (`https://tiles.openfreemap.org/styles/liberty`, `© OpenFreeMap © OpenStreetMap` attribution). No API key needed.
- **Address search & reverse geocoding (optional):** Geoapify (`https://api.geoapify.com/v1/geocode`), 3,000 credits/day
  free tier with no payment card. Requires `"Powered by Geoapify"` attribution (rendered by `MapPlaceSearch`).

## Setup (optional Geoapify key)
1. Create a free account at Geoapify (no credit card required).
2. Create an API key restricted by HTTP referrer: `https://*.satio.website/*`, plus custom shop domains.
3. Set build variable `VITE_MAP_SEARCH_KEY` on Cloudflare storefront builds (`satio-storefront-test` and
   `satio-storefront`), then rebuild. Never commit the key; `.env` files stay out of git.
4. If `VITE_MAP_SEARCH_KEY` is unset or hits its daily limit, only the search box and reverse-geocode pre-fill are
   skipped. The map, manual pin drag, and one-tap device GPS keep working.

## What the code does
- `artifacts/store/src/lib/maps/maplibre-map.ts` lazy-loads MapLibre GL JS and its CSS once per page only when the
  customer opens the map or taps `"Mənim yerim"`.
- `artifacts/store/src/lib/maps/geoapify.ts` calls Geoapify autocomplete (`filter=countrycode:az`, 350 ms debounce,
  min 3 chars) and reverse geocoding.
- `artifacts/store/src/lib/maps/location.ts` validates Azerbaijan bounds (`lat 38.3..41.95`, `lng 44.7..50.9`),
  rounds to 6 decimals, and maps common delivery city names to initial map centers (Baku fallback).
- Both `cloudflare/worker.ts` and `artifacts/store/public/_headers` allow `https://tiles.openfreemap.org` and
  `https://api.geoapify.com` in `connect-src`, keep `worker-src 'self' blob:`, and keep
  `Permissions-Policy: geolocation=(self)`.
- Admin/courier navigation links (`artifacts/store/src/lib/maps/map-links.ts`) open Google Maps, Waze, Yandex Maps,
  and Apple Maps by URL with zero API keys.
