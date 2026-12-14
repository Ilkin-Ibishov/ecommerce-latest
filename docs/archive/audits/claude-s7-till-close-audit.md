# Audit: claude/s7-till-close
Spec: docs/archive/tasks/s7-till-close.md (read as the docs/tasks spec)   Reviewed: c07dbd48acb841ef0feeb48ecb729ecbade956ab   Date: 2026-12-14

Not read, on purpose: the design note, the builder's audit notes and docs/decisions.md.

## Verdict
BLOCK. A seller can hand back a deposit in cash on a hold that is still active, and the hold is then picked up with
that deposit still counted as paid, so the shop gives the goods away for the refunded amount. Several courier-cash
rules (extra cash shown to the owner, debt after a reopen) also do not hold.

## Findings

### 1. A cash deposit refund on an active hold leaves paid_amount unchanged, and pickup still credits the refunded deposit  [severity: blocker]
- Where: supabase/migrations/20261215150700_s7_cash_movement_functions.sql:57-76 (it refuses only `status = 'fulfilled'`
  and never touches `reservations.paid_amount` or the status); fulfil_reservation in
  supabase/migrations/20261214140400_hold_pickup_zero_price.sql:58 (`v_new_paid := v_res.paid_amount + v_final`) and :75
  (`deposit_amount = v_res.paid_amount`); artifacts/store/src/components/admin/cash/ReservationPicker.tsx:24 (offers
  every hold that is not fulfilled, active ones included).
- Failing scenario: a hold has agreed_price 100 and a 50 AZN cash deposit (status active, paid_amount 50). A seller
  opens Kassa, picks "deposit refund", picks that hold and records 50 AZN with any reason and person. The call passes:
  room = 50 − 0 − 0. Expected cash drops by 50 and the 50 leaves the box. The hold is still active with paid_amount 50.
  At pickup, fulfil_reservation requires a final payment of only 50, posts a sale of 100 with deposit_amount 50, and
  the customer leaves with goods worth 100 for 50 AZN. Nothing on the hold, its slip or its sale shows the refund. The
  only trace is a cash_movements row with a reservation_id that no other function reads.
- Invariant or spec clause violated: AC 2 "− deposit refunds" (a refund must take the deposit away, not leave it
  counted toward the price as well); rules §6 "Reservation deposits are paid by a recorded method … at the hold date the
  owner decides to refund or keep it". A refund on a live hold either has to be refused, or has to lower paid_amount
  or close the hold under the same lock.

### 2. Reopening a hand-over whose shortfall was already paid by later extra cash leaves the courier with a negative debt, and the extra cash is never flagged  [severity: major]
- Where: supabase/migrations/20261215150800_s7_courier_handover_functions.sql:107-112 (balance = Σshortfall −
  Σdebt_paid over hand-overs that are not reopened), :210-216 (surplus first pays `GREATEST(balance,0)`), :285-288
  (a reopen only flips the status and the order rows); write_off at :318 refuses any amount when the balance is
  negative.
- Failing scenario: a seller's hand-over H1 for courier C has expected 100 and cash 80, so its shortfall is 20 and
  C's balance is 20. H1 waits for the owner. The next day H2 has expected 50 and cash 70. The surplus of 20 is recorded
  as debt_paid 20 and extra 0, and C's balance is 0. The owner then reopens H1 (wrong orders ticked). H1's shortfall
  leaves the sum but H2's debt_paid stays, so C's balance is −20. The 20 AZN that C over-paid on H2 is now neither debt
  nor extra cash: no screen flags it, and CourierDebtsTable shows −20 with no action. On the next hand-over, H3 has
  expected 60 and cash 40, so its shortfall is 20 and C's balance goes back to 0. A real 20 AZN shortfall then
  shows as no debt. The S10 debt-limit block, which reads courier_cash_debts, inherits the understated balance. The
  same happens when the owner writes debt off and then reopens the hand-over that made it.
- Invariant or spec clause violated: AC 15 "Cash above it pays the courier's open debt first; the rest is extra cash,
  recorded and flagged for the owner"; AC 16 "the courier's debt from it is undone" (here it is over-undone); rules §6
  "extra cash … never kept silently".

### 3. Extra cash is never shown or flagged to the owner anywhere  [severity: major]
- Where: artifacts/store/src/components/admin/cash/history/CourierHandoversTable.tsx:13-16 and its columns (no
  extra_amount or debt_paid column); artifacts/store/src/pages/admin/CourierHandoverPage.tsx:72 (the result shows only
  the shortfall, and only to the owner); supabase/migrations/20261215150600_s7_cash_box_functions.sql:180-184
  (cash_box_state counts waiting closes and hand-overs, not hand-overs with extra cash).
- Failing scenario: the owner takes a hand-over with expected 50 and cash 65 from a courier with no debt. The row is
  stored with extra_amount 15 and status confirmed at once, so it never shows as waiting. The result says only
  "saved". The history table has no column for extra cash, and the box page has no count of it. A seller's hand-over
  with extra 15 waits for the owner, but the owner's row shows expected 50 and cash 65 with no "extra" mark. The data
  is in the API answer (GET /admin/courier-handovers selects extra_amount), but no screen shows it. AC 20 ("result with
  shortfall or extra") is also unmet: a seller sees neither, and the owner never sees the extra.
- Invariant or spec clause violated: AC 15 "flagged for the owner"; AC 20 "result with shortfall or extra"; rules §6
  "extra cash handed over is recorded and marked for the owner to check, never kept silently".

### 4. The recount is not blind, and the owner can never see the counts behind a close, so a seller's shortage over 5 AZN can close as difference 0  [severity: major]
- Where: supabase/migrations/20261215150600_s7_cash_box_functions.sql:244-251 (each count answers with expected and the
  difference), :284-296 (a close uses only the latest count); artifacts/api-server/src/routes/admin/cash-box.ts:59-61
  (the closes list has no counts); no route or screen reads cash_counts (grep over api-server and store finds it only
  in store-export-tables.ts).
- Failing scenario: expected is 400. A seller counts 370 and the answer shows expected 400 and difference −30. The
  seller "recounts" and types 400 exactly. The close uses that count, so its difference is 0, it needs no reason,
  needs_owner is false, and nothing waits for the owner. The first count (−30) is kept in cash_counts, but the owner's
  close history shows only expected 400 and counted 400. No owner screen or API lists the counts of a period, so the
  owner cannot see that the first count was short.
- Invariant or spec clause violated: AC 8 "A seller's close with a difference above 5.00 AZN … waits for the owner";
  AC 4 "Every count is kept, with who and when" (kept, but out of the owner's reach). The spec's own wording lets the
  recount see expected, so the defect is that nothing exposes the earlier counts: show the period's counts with the
  close, or send a close to the owner when any count of the period differed by more than 5.

### 5. A seller's close answer carries the store's lifetime cash totals and the period's breakdown by kind  [severity: minor]
- Where: supabase/migrations/20261215150600_s7_cash_box_functions.sql:315 (`to_jsonb(v_row) || {'period': …}`, and the
  row holds `totals`); artifacts/api-server/src/routes/admin/cash-box.ts:53-56 (no `shape` for a seller, unlike the
  hand-over route).
- Failing scenario: a seller POSTs /admin/cash/closes. The 201 body includes `totals` (all-time cash sales, cash debt
  repaid, courier cash, top-ups, owner take-outs and deposit refunds since the first sale) and `period` (this period's
  amounts by kind). cash_box_state takes care to give a seller none of this.
- Invariant or spec clause violated: AC 19 "Sellers see the movement form and their own close only"; rules §6 "Only
  the owner sees the money page (… the cash box …)".

### 6. Client-key replays compare only some fields, so a resend with other details returns the first record as success  [severity: minor]
- Where: supabase/migrations/20261215150700_s7_cash_movement_functions.sql:50-51 (not person, not reason);
  20261215150800_s7_courier_handover_functions.sql:179 (not the orders or their methods);
  20261215150500_s7_debt_entry_client_key.sql:50 (not the method).
- Failing scenario: a client calls POST /admin/courier-handovers twice with key K, the same courier and 0 cash. The
  first call has orders A and B. The second has orders C and D. The second call returns the A and B hand-over with
  `replayed: true` and 201, so C and D are never settled while the caller thinks they are. The same applies to a
  repayment resent as card after a cash one under one key: the cash entry is returned. The store screens regenerate
  the key when these fields change, but the database does not refuse a reused key, although its comments say it does
  ("ST141 … a client key reused for different details").
- Invariant or spec clause violated: AC 11 "Sending the same movement or repayment twice with the same client key
  records it once" (a different request under the same key is not the same movement and should be refused).

### 7. The owner cannot add the optional approval note  [severity: minor]
- Where: artifacts/store/src/components/admin/cash/history/CashClosesTable.tsx:24 (`cashPost(…/approve)` with no body,
  and no field for a note).
- Failing scenario: the owner approves a seller's −12 AZN close. The API and database take a note, but the screen
  sends none and offers no field for it.
- Invariant or spec clause violated: AC 8 "The owner approves it with an optional note".

### 8. "A courier's delivered orders" is every delivered order of the store, for every courier  [severity: minor]
- Where: supabase/migrations/20261215150800_s7_courier_handover_functions.sql:69-79 and :189-199 (nothing ties an order
  to the courier).
- Failing scenario: courier A delivers order X (50 AZN cash). A seller picks courier B by mistake, ticks X and types
  0 cash. The hand-over is accepted: B gets 50 AZN of debt and X leaves the list, so A's cash for X is never asked for.
  Nothing in the database can catch this.
- Invariant or spec clause violated: AC 13 "The hand-over list shows a courier's delivered orders". The spec's own Out
  of scope puts courier assignment in S10, so the clause cannot be enforced in this slice. Record it as an accepted gap
  rather than leave it unenforced without a note.

## Checked and found sound
- Two closes of one period at once: both take the cash-box advisory lock. The second gets a fresh snapshot after the
  lock, sees that the chain head moved and raises ST128. uq_cash_closes_prev is the backstop, and its unique_violation
  is mapped to ST128.
- Money recorded while a close runs: expected cash = the last kept amount + (cumulative totals now − the totals
  snapshot stored on the last close). A sale, repayment, deposit, hand-over, reopen or void that commits after the
  close's snapshot lands in the next period's delta. Nothing is lost or counted twice. The close statements run in a
  VOLATILE function after the lock, so the snapshot is taken after the lock.
- Pre-start money: the start stores the totals at that moment, so earlier rows never count. A held (needs_owner) sale
  counts when it turns posted. A voided sale's cash leaves the period in which it is voided, also after a close.
- The blind count on GET /admin/cash/box: a seller gets only started, since, the period id and their own counts.
  expected, opening, period, closes_waiting and handovers_waiting are owner-only.
- Courier debt hidden from sellers: GET /admin/couriers/cash trims rows to id, name and phone for a seller. The
  hand-over answer drops courier_balance, debt_paid and extra_amount. The history, movements and closes lists are
  ownerOnly, and the database role checks repeat this. A courier is refused by requireStaffOrAdmin (403) and by
  cash_box_role (ST120).
- Counts: only the 13 denominations; whole numbers from 0 to 100000; non-numbers, fractions and negatives raise ST122.
  An empty count is 0.
- Close math: needs a count (ST123); a second count when the latest one differs (ST123); a reason when it differs
  (ST124); kept amount from 0 to counted with at most 2 decimals (ST125); the person who took the rest must be an
  owner or seller of the store (ST126). needs_owner is `staff AND abs(diff) > 5`, so exactly 5.00 does not wait. CHECK
  constraints repeat the math.
- Approving twice: the row is locked FOR UPDATE and re-checked, and the immutability trigger allows one approval only.
  Any other UPDATE or DELETE on cash_closes, cash_counts, cash_movements, reservation_payments or
  courier_debt_writeoffs raises ST144.
- Movements: amount > 0 with 2 decimals (ST129), a reason and a person in the store. A reversal is owner-only, needs a
  reason, cannot reverse a reversal and is done once per movement: the check runs under the lock, with
  uq_cash_movements_reverses as backstop. A deposit refund is capped at the cash paid on the hold less earlier
  refunds that were not reversed.
- The same client key sent concurrently (movement, hand-over, repayment): the requests serialize on the cash-box,
  order-row or counter-debt lock, and the second sees the first and replays it. Unique indexes on
  (store_id, client_key) back this up.
- Two hand-overs of one order at once: the order rows are locked in id order before the cash-box lock. The second
  re-checks for an active row after the lock (ST141), with uq_courier_handover_orders_active as backstop. The lock
  order (orders, then the box) is the same in reopen, and start, count, close, movements and write-off take only the
  box lock, so these steps cannot deadlock.
- Confirm against reopen at once: both lock the hand-over row. Confirm after a reopen raises ST142, and reopen after a
  confirm is allowed by spec. The status-path triggers allow only waiting→confirmed and waiting|confirmed→reopened,
  and order rows change only active→false on a reopened hand-over.
- Cross-store: every function scopes to default_store_id(), calls assert_row(s)_in_store on the ids it is given, and
  courier_cash_debts reads nothing for another store's id. The list routes go through storeDb, and the new tables are
  in STORE_SCOPED_TABLES_AFTER_T1. The embeds use the composite (store_id, user) foreign keys. RLS: admin read for
  authenticated plus the RESTRICTIVE store_isolation, store_api scoped to its store, no client write grants. All new
  functions are revoked from anon, authenticated and store_api.
- Deposit method: create_reservation and record_reservation_payment default to cash, refuse other methods, and write
  reservation_payments. Only cash enters expected cash. fulfil_reservation counts the deposit through deposit_amount,
  not as a sale payment, so it is not counted twice.
- Courier debt is not read by the customer debt cap (counter_store_open_debt and counter_customer_debts are
  untouched).
- Store purge: the new self-referencing keys (prev_close_id, reverses_id) are deleted in one statement per table.
  cash_closes.count_id has no foreign key, so the purge order has no cycle.

## Checks run
typecheck: `pnpm run typecheck` passed (exit 0; api-server, store, scripts, supabase-types).
tests: `pnpm test:unit` passed, 206 files and 1538 tests (exit 0). This script runs only the store-unit and
env-validation projects. The api-server route tests, the serial test (tests/serial/s7-cash-box.serial.test.ts) and
pgTAP (supabase/tests/s7_till_close.test.sql) were not run by me: the local database was in use by another process. CI
runs them.
audit:invariants: `pnpm run audit:invariants` reported "All invariant checks passed" (every rule 0 total, 0 new;
exit 0).

## Builder's response (2026-12-14, same branch)
1. Fixed. A deposit refund needs a released or expired hold (`record_cash_movement`); the refund picker offers only
   those. pgTAP and the serial test refund on an active hold (refused), release it, then refund.
2. Fixed. `reopen_courier_handover` refuses (ST142) when the courier's debt would go below 0; the owner reopens the
   later hand-over first. A written-off shortfall stays: its hand-over cannot be reopened (open item in the notes).
3. Fixed. The hand-overs list shows debt paid and extra cash (extra in amber); the owner's save message names the
   shortfall, the debt paid and the extra.
4. Fixed. `cash_closes.first_difference` keeps the closer's first count against expected; a seller's close goes to the
   owner when the first or the last count is more than 5 AZN off. The closes list shows the first count when a
   recount changed it. pgTAP covers 85 then 95 against 95.
5. Fixed. A seller's close answer leaves out `totals` and `period` (`hideFromSeller`, with a route test that also
   covers the hand-over answer).
6. Fixed. A resent key with other details is refused: movement person and reason, hand-over orders and methods,
   repayment method.
7. Fixed. Approving a close opens a dialog with an optional note.
8. Accepted gap: courier assignment is S10's (`orders.courier_id`); recorded in the S7 notes.
