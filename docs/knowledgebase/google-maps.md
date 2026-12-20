# Google Maps (delivery pin, #502)

Checkout can show an optional map so the customer pins the delivery point. The text address stays required, so the
shop works the same without a key or when Google is down. The map loads only when the customer presses
"Mark on the map", so customers who never open it cost nothing.

## Setup (one billing account for the whole platform)
1. Google Cloud project for the platform, linked to one billing account. Shops do not bring their own key.
2. Enable only: Maps JavaScript API and Places API (New).
3. Create a browser key and restrict it:
   - Application restriction: websites `https://*.satio.website/*`, plus each custom shop domain.
   - API restriction: Maps JavaScript API and Places API (New) only.
4. Budget on the billing account with alerts at 50%, 90% and 100%, sent to the owner.
5. Quotas (APIs & Services > each API > Quotas): set a requests-per-day cap on map loads, autocomplete requests and
   place details, at about the free monthly amount divided by 30, so a bug or abuse stops at the cap instead of
   running up a bill. Check the amounts on Google's pricing page, they change.
6. Build variable `VITE_GOOGLE_MAPS_BROWSER_KEY` on the Cloudflare storefront builds (test and production), then
   rebuild. Never commit the key; `.env` files stay out of git. A browser key is visible in the page by design,
   which is why the restrictions in step 3 matter.

## What the code does
- `artifacts/store/src/lib/maps/google-maps.ts` loads the API once, with `loading=async`, `region=AZ` and the shop's
  language.
- Search uses Places API (New) autocomplete, limited to Azerbaijan, with one session token per search so Google
  bills the typing and the pick as one session.
- A pin outside Azerbaijan's box is refused in the browser and by the database (lat 38.3 to 41.95, lng 44.7 to 50.9).
- The storefront CSP allows `maps.googleapis.com`, `maps.gstatic.com` and `places.googleapis.com`, and
  `Permissions-Policy` allows geolocation for the shop itself (`cloudflare/worker.ts`, `artifacts/store/public/_headers`).
