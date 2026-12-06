# ORD-007: Aged-holds threshold selector does nothing — UI sends `threshold_days`, API reads `days`

Status: fixed
Severity: medium
Type: bug
Area: Reservations / AgedReservationsList
Files: artifacts/store/src/components/admin/AgedReservationsList.tsx:25, artifacts/store/src/components/admin/AgedReservationsList.tsx:33, artifacts/api-server/src/routes/admin/reservations.ts:103

## Problem
The aged list sends `?threshold_days=<n>`; the endpoint reads `req.query.days` and falls back to 7. Whatever the owner picks (default "30+ days old (standard)"), the list always shows holds older than 7 days, and the empty-state text names the wrong threshold.

Today this is masked by API-002 (every `/admin/reservations*` route answers 403 because the guard selects the missing `users.name`); it surfaces as soon as API-002 is fixed.

## Evidence
- `AgedReservationsList.tsx:25` `useState("30")`; `:33` ``apiUrl(`/admin/reservations/aged?threshold_days=${daysThreshold}`)``
- `reservations.ts:103` `const days = req.query.days ? parseInt(String(req.query.days), 10) : 7;`
- A non-numeric `days` gives `NaN` → `new Date(NaN).toISOString()` throws (`:104`).

## Impact
Owner releases or chases deposits based on a list that does not match the selected age; the "standard 30 days" view actually shows 7-day holds.

## Fix
Send `days` from `AgedReservationsList.tsx:33` (or read `threshold_days` in the API), and validate the param as a positive integer with a 400 otherwise.

## Acceptance
- Selecting 60 returns only holds created ≥ 60 days ago.
- `?days=abc` returns 400, not 500.

## Resolution
- `artifacts/store/src/components/admin/AgedReservationsList.tsx`: Updated aged reservations fetch to send `?days=${daysThreshold}` instead of `threshold_days`, cleared prior error state on fetch, and surfaced non-OK responses.
- `artifacts/api-server/src/routes/admin/reservations.ts`: Validated `days` (and legacy `threshold_days`) as a strict positive integer and returned HTTP 400 otherwise instead of silently falling back to 7.
- Verified with unit tests in `artifacts/store/src/__tests__/ord-wave2b-medium.test.ts`.
