# Checkout map pin: the customer marks the delivery point on Google Maps

Status: waiting for the owner's approval. No code yet.

## Problem

Checkout takes the address as free text only. The courier's map button searches for that text
(`CourierMapDialog.buildMapTargets`), so a vague or misspelt address opens the wrong place or nothing.

## What changes for people

- **Customer:** a "Xəritədə seç" button under the address field opens a map. They move the map under a fixed pin, or
  tap "Mənim yerim", and confirm. The address text is filled in from the point; they add the flat and entrance.
- **Courier:** the map button opens the exact point in Google Maps, Waze, Yandex or Apple Maps.
- **Owner and sellers:** the order page shows a link to the point.
- **The pin is optional.** If the map does not load or permission is refused, the customer types the address as today.
  An order is never blocked by the map. The address text stays required.

## Design

1. **Data.** `orders` gets `delivery_lat numeric(9,6)` and `delivery_lng numeric(9,6)`, both nullable, with one check:
   both or neither, and in range. Old orders stay empty, so no backfill; the migration applies to an empty and to a
   filled database. Coordinates are not packed into `delivery_address`: staff edit that text.
2. **Saving.** `place_order` and `place_order_with_delivery` take `p_lat` and `p_lng` as last arguments, default null, so
   the pin commits with the order. Adding arguments creates an overload, so the migration drops and recreates both from
   their latest definitions, with the same settings and grants. The API passes arguments by name, so the API already on
   Railway keeps working after the migration.
3. **A stale pin is worse than none.** A trigger on `orders` clears the pin when `delivery_address` changes, or when a
   city already set changes, unless the same update sets a new pin. It covers staff edits without touching `edit_order`,
   and a by-hand removal of a customer's address (rules §10) removes the pin too. The first city, written during
   placement, must not clear it.
4. **API.** `CreateOrderBody` gets optional `delivery_lat` and `delivery_lng`; one without the other is a 400. `CourierOrder`
   returns both. Coordinates are never logged.
5. **Map.** A native `<dialog>` and Google's own script, with no npm package. The script loads only when the dialog opens,
   so other visitors cost nothing. Confirming makes one reverse-geocode call. The map opens at the chosen city, else
   Baku. Found text replaces the field only if it is empty or still holds an automatic value (profile or earlier pin);
   text the customer typed is kept. The pin is not sent for a pickup method.
6. **Key.** `VITE_GOOGLE_MAPS_API_KEY`, a build variable. Without it the button is hidden, so this can merge before the key
   exists. The browser sees the key by design; it must be limited to our domains and to the two APIs used.
7. **Headers.** `cloudflare/worker.ts` and `artifacts/store/public/_headers` allow the Google Maps hosts in the CSP and
   `geolocation=(self)`. The CSP is per site, not per page. Take the host list from Google's CSP guide.

## Cost

Google bills a map load and a geocode separately. Each is free up to 10,000 a month, then $7 and $5 per 1,000
([price list](https://developers.google.com/maps/billing-and-pricing/pricing), read 2026-12-19). The total is for all
shops on the platform together. Set a daily quota of about 320 on each API, so the free amount cannot be passed; over
the quota the customer types the address.

## Alternatives rejected

- **OpenStreetMap with Leaflet:** no key or card, but the owner asked for Google Maps, and it adds a package.
- **"Use my location" without a map:** wrong when ordering from work or for someone else.
- **Making the pin required:** a map failure would stop sales.

## Not in this change

A map on the phone-order page, a pin saved in the profile, address search inside the map, and a fee by distance.

## Acceptance criteria

1. A confirmed pin is saved with the order and the courier's links open those coordinates, not the text.
2. An order without a pin places and opens on the courier's screen exactly as today.
3. With no key, a failed script or refused location, checkout still completes.
4. Changing the address text or the city in admin clears the pin; editing only the name or note keeps it.
5. One coordinate alone, or one out of range, is refused by the API and by the database.
6. A pickup order has no pin.
7. The dialog works by keyboard and on a 375 px phone, in az, ru and en.

## Tests

pgTAP: placement with and without a pin, both checks, the trigger, grants. Unit: body validation, map links with and
without a pin, the text-replacement rule, the hidden button. By hand: the real map, once a key exists.

## Needed from the owner

1. Approval of this note: the pin is optional, and one platform key serves every shop.
2. A Google Cloud account with a payment card and an API key (Maps JavaScript API and Geocoding API).

## To check during the build

- Google's terms on keeping the address text that geocoding returns. The coordinates are the customer's own choice. If the
  text may not be kept, show it only as a hint and do not fill the field.
- Own shop domains: each must be added to the key's allowed list, or its button stays hidden.
