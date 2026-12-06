# API-005: Reservation payment and creation are read-then-write races (lost payments, double holds)

Status: fixed
Severity: high
Type: bug
Area: Admin API — reservations / deposits
Files: artifacts/api-server/src/routes/admin/reservations.ts:219-249, artifacts/api-server/src/routes/admin/reservations.ts:156-196, artifacts/api-server/src/routes/admin/reservations.ts:340-369

## Problem
`POST /admin/reservations/:id/payment` reads `paid_amount` and computes `paid_amount + amount` in Node.
It then writes the absolute value back with no lock and no compare-and-set. If two installments are
recorded at the same time (two tills, a double tap, a retry), both read the same old value and the
second write overwrites the first, so one payment is lost. Creating a reservation has the same shape:
it reads `available_quantity`, checks it in Node, then inserts. Two staff can reserve the last unit
at once. `fulfil_reservation` locks its row (`remote_schema.sql:1221-1225`), but these two paths take
no lock.

## Evidence
- Payment: `reservations.ts:219-224` `select("*")`; `:234` `const newPaid = Number(resRow.paid_amount) + amount;`;
  `:241-246` `update({ paid_amount: newPaid })...eq("id", id)` (no `.eq("paid_amount", resRow.paid_amount)`).
  The DB check `paid_amount <= agreed_price` (`schema.snapshot.txt:544`) does not catch a lost update.
- Creation: `reservations.ts:156-175` reads `product_variant_availability` and compares `available < quantity` in JS,
  then `:179-196` inserts. No trigger on `reservations` re-checks availability (`schema.snapshot.txt` lists none).
- The owner's price edit (`reservations.ts:340-369`) has the same read-check-write shape. If it runs
  concurrently with a payment, `agreed_price` can end up below what was paid; the DB check then rejects it
  as a 500 with the raw constraint message.
- Overlaps with: ORD-005.

## Impact
A customer's deposit goes missing from the record, so the shop later demands money already paid, or the
cash drawer does not reconcile. Two customers can each hold the last unit, so one is turned away after
paying a deposit.

## Fix
Make the payment one atomic statement: an RPC `record_reservation_payment(p_id, p_amount, p_actor)` that
locks the row `FOR UPDATE`, checks `status = 'active'` and the remaining balance, adds `p_amount`, and
returns the row. Do the same for creation: `create_reservation(...)` locks the variant row (as the
stock functions do) and checks availability inside the transaction. The routes keep their Zod parsing
and map RPC error codes to 400/404/409.

## Acceptance
- Ten parallel payments of 1 AZN on a reservation with 10 AZN outstanding end with `paid_amount = agreed_price` and no lost update (api-integration test).
- Two parallel reservations for the last available unit: one succeeds, one gets 409/400.

## Resolution
- **Commit:** `7cda7f0`
- **Changes:** Replaced JS read-check-write flows in `artifacts/api-server/src/routes/admin/reservations.ts` with locking Postgres RPCs (`create_reservation`, `record_reservation_payment`, `update_reservation_price`) in `supabase/migrations/20261205120100_atomic_reservation_rpcs.sql` and conditional `status = 'active'` updates on release, mapping `ST001`/`ST014`/`ST017`/`ST019`/`23505` to HTTP 409, `ST016` to 404, and `ST002`/`ST015`/`ST018`/`ST030`/`22P02` to 400.
- **Tests:** `artifacts/store/src/__tests__/ord-reservations-api.test.ts` and `supabase/tests/reservation_atomic_ops.test.sql` (live `api-integration` tier requires CI Supabase + running server).
