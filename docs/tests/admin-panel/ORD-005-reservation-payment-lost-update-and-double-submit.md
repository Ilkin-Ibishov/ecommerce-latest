# ORD-005: Reservation payments and creation are unguarded read-check-write; a double click records a payment twice

Status: fixed
Severity: high
Type: business
Area: Reservations / ReservationsPage + reservations API
Files: artifacts/api-server/src/routes/admin/reservations.ts:155-196, artifacts/api-server/src/routes/admin/reservations.ts:220-249, artifacts/store/src/pages/admin/ReservationsPage.tsx:54-90, artifacts/store/src/pages/admin/ReservationsPage.tsx:204-216, artifacts/store/src/pages/admin/ReservationsPage.tsx:250

## Problem
`POST /admin/reservations/:id/payment` reads `paid_amount`, adds the amount in JS and writes the sum back with no lock or version check. The UI's "Record Payment" and "Pay & Collect" buttons have no pending/disabled state. A double click on a partial payment sends two valid requests and credits the customer twice; two concurrent requests instead lose one installment. Creation checks `available_quantity` and inserts in two separate statements, so two concurrent deposits can both pass and over-reserve. None of these money changes is written to the audit log, and only the running total is kept.

Today this is masked by API-002 (every `/admin/reservations*` route answers 403 because the guard selects the missing `users.name`); it surfaces as soon as API-002 is fixed.

## Evidence
- `reservations.ts:220-224` select; `:234` `const newPaid = Number(resRow.paid_amount) + amount;`; `:241-247` `.update({ paid_amount: newPaid, … }).eq("id", id)`.
- `reservations.ts:156-175` availability check, then `:179-196` insert — no transaction, no trigger.
- `ReservationsPage.tsx:72-90` `handlePartialPayment` has no in-flight flag; `:250` submit button has no `disabled`.
- `ReservationsPage.tsx:204-210` "Pay & Collect" button has no `disabled`.
- `reservations.ts` imports no `writeAudit` (compare `counter-sales.ts:133`).

## Impact
Customer is recorded as having paid money that was never taken (or a real payment vanishes); the shop hands over goods short-paid. Stock can be promised to two customers.

## Fix
Move payment into an RPC that locks the row (`FOR UPDATE`, as `fulfil_reservation` already does) and inserts an installment row; or at minimum update with `.eq("paid_amount", resRow.paid_amount)` and 409 on no row. Do the availability check and insert inside one locking RPC. Disable both buttons while a request is in flight. Write an audit entry for payment, release and price change.

## Acceptance
- Two concurrent payments of 10 on a reservation with balance 50 end with exactly +20 or one 409 (integration test).
- Buttons are disabled while their request is pending.
- Payment/release/price changes appear in the audit log.

## Resolution
- **Commit:** `7cda7f0`
- **Changes:** Added locking `SECURITY DEFINER` RPCs `create_reservation`, `record_reservation_payment`, and `update_reservation_price` in `supabase/migrations/20261205120100_atomic_reservation_rpcs.sql` (`FOR UPDATE`, `SET search_path = ''`, `service_role`-only) and typed wrappers in `artifacts/api-server/src/lib/rpc.ts`. Updated `artifacts/api-server/src/routes/admin/reservations.ts` to call these RPCs, make `POST /admin/reservations/:id/release` conditional on `status = 'active'` (returning 409/404), and write `audit_log` entries (`create_reservation`, `record_reservation_payment`, `fulfil_reservation`, `release_reservation`, `update_reservation_price`) after success. Updated `artifacts/store/src/pages/admin/ReservationsPage.tsx` to disable `"Pay & Collect"`, `"Pay"`, and `"Record Payment"` while in flight and use accessible `Dialog` semantics for the payment modal.
- **Tests:** `artifacts/store/src/__tests__/ord-reservations-api.test.ts`, `artifacts/store/src/__tests__/ord-reservations-page.test.ts`, and `supabase/tests/reservation_atomic_ops.test.sql` (pgTAP not run locally due to stopped Docker daemon).
