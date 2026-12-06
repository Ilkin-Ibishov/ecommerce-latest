# ORD-009: Reservation numbers are the last 6 digits of a millisecond timestamp and will collide

Status: fixed
Severity: medium
Type: bug
Area: Reservations / reservations API
Files: artifacts/api-server/src/routes/admin/reservations.ts:177-200, supabase/migrations/20261130061537_remote_schema.sql:585

## Problem
`reservation_number` is `RES-` + `Date.now().toString().slice(-6)`, i.e. the timestamp modulo 1,000,000 ms. The same number recurs every ~16.7 minutes, and with a few thousand reservations a collision with some earlier one is near-certain. The column is `UNIQUE`, so a collision makes the insert fail and the cashier gets a raw 500.

Today this is masked by API-002 (every `/admin/reservations*` route answers 403 because the guard selects the missing `users.name`); it surfaces as soon as API-002 is fixed.

## Evidence
- `reservations.ts:177` `` const reservationNumber = `RES-${Date.now().toString().slice(-6)}`; ``
- `remote_schema.sql:585` `CONSTRAINT "reservations_reservation_number_key" UNIQUE (reservation_number)`
- `reservations.ts:198-200` `if (insertErr) return res.status(500).json({ error: insertErr.message });`

## Impact
Random deposit-creation failures at the till; numbers are not sequential, so the paper slip given to the customer is hard to look up.

## Fix
Generate the number in the database (a sequence or an identity column formatted as `RES-000123`), as `counter_sales.sale_number` already is, and drop the JS generator.

## Acceptance
- Two reservations created exactly 1,000,000 ms apart get different numbers and both inserts succeed.
- Numbers increase monotonically.

## Resolution
- Verified `artifacts/api-server/src/routes/admin/reservations.ts` (`POST /admin/reservations`) no longer generates a 6-digit millisecond timestamp `RES-...` suffix and instead delegates reservation creation to `createReservation` (`public.create_reservation` RPC in `supabase/migrations/20261205120100_atomic_reservation_rpcs.sql`).
- Verified `public.create_reservation` generates collision-resistant `'RES-' || upper(substr(replace(pg_catalog.gen_random_uuid()::text, '-', ''), 1, 8))` numbers inside Postgres when `p_reservation_number` is omitted.
- Added regression coverage in `artifacts/store/src/__tests__/ord-cnt-wave2c-medium.test.ts`.
