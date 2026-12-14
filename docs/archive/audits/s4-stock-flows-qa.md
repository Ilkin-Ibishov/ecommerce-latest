# S4 stock flows: QA plan (G1)

Spec: `docs/archive/tasks/s4-stock-flows.md` (26 criteria). Design note: `docs/archive/design-notes/s4-stock-flows.md` (being written).
Rules: `docs/rules/03-stock.md` §3, `docs/rules/05-counter.md`. Red tests (G2) come after the design note; rows marked
**DN** take function, column, route, error-code or screen names from it, and no test invents one before then.

## Ledger invariant, checked in every stock file
Each `supabase/tests/s4_*.test.sql` file uses its own fixed variant-id prefix (as `s3_freeze_cost.test.sql` does)
and runs these checks after each flow and once more as the last tests before `finish()`:
- **On hand = ledger:** for each variant of the file, `product_variants.on_hand` = `sum(stock_movements.quantity_delta)`.
- **Every movement valued:** no `stock_movements` row of the file without a `stock_movement_costs` row.
- **Available ≥ 0 through orders:** computed raw as on hand − `sum(reservations.quantity)` where `status = 'active'`,
  not from `product_variant_availability.available_quantity`, which is clamped by `GREATEST(0, …)` and can never show
  a negative; equivalently `deficit_quantity = 0`. Checked after every place-order and courier-assignment step. A
  till sale with `reservation_override` may leave a deficit (AC13); that case asserts the deficit equals the override.
- **No quantity change without a movement:** each new S4 writer that must not move stock (release, mark not
  returned, waive, refused-line entry) asserts on hand and the movement count are unchanged.
- **Integrity:** `select count(*) from public.verify_stock_integrity() where variant_id::text like '<prefix>%'` = 0.

## Criteria
| AC | Proof | Tier | File |
|---|---|---|---|
| 1 order reserves (`order_hold` per line), on hand 5, available 3, no `online_sale` | ledger asserts; reservation linked to the order line **DN** | pgTAP | `supabase/tests/s4_order_reservations.test.sql` |
| 2 available 1, order of 2 refused ST014, flag off and on, nothing saved | `throws_ok` ×2; no `orders`/`order_items`/`reservations` row | pgTAP | same |
| 3 cancel at `pending`/`phone_verified` releases, no movement, coupon released | movement count, on hand, reservation `released`; coupon as `order_cancel_coupon_release.test.sql` | pgTAP | same |
| 4 `courier_assigned`: one `online_sale` per tracked line, cost kept, holds not active, available unchanged | `order_item_costs` row per line; available before = after | pgTAP | same |
| 5 short on hand at assignment refused, flag off and on, nothing changes; API 409 lists each item, on hand, needed | pgTAP refusal (code **DN**); API body shape **DN**, status stays `phone_verified` | pgTAP; integration | same; `artifacts/api-server/tests/s4-stock-flows.integration.test.ts` |
| 6 cancel at `courier_assigned` or `refused_at_delivery`: no movement, all units with the courier | courier-units row per line **DN** | pgTAP | `supabase/tests/s4_courier_returns.test.sql` |
| 7 receive k: one `customer_return` of k; over-receive refused; courier 403 | ledger asserts; refusal code **DN**; seller and owner allowed, courier token 403 | pgTAP; integration | same; `s4-stock-flows.integration.test.ts` |
| 8 `delivered` with r refused units: r with the courier, no movement | refused-line input **DN** | pgTAP | `s4_courier_returns.test.sql` |
| 9 not returned: owed = round(line_total × units ÷ quantity, 2); waive needs a note, keeps amount, note, owner; seller 403 | case with a third (e.g. 10.00 × 1 ÷ 3 = 3.33); no movement | pgTAP; integration | same; `s4-stock-flows.integration.test.ts` |
| 10 pre-S4 order (has `online_sale`, no hold) cancels back once | fixture built as the old path wrote it **DN**; one restock movement | pgTAP | `s4_order_reservations.test.sql` |
| 11 till "there are N": +2 `stocktake_correction` by the seller with note + sale, on hand 0; N=4, N=1 refused; failed sale keeps no correction | payload field **DN**; failure forced by a payment sum mismatch (ST027) | pgTAP | `supabase/tests/s4_till.test.sql` |
| 12 reserved + short: correction refused; plain sale held `needs_owner`, no movement; approval takes cost at approval | `post_pending_counter_sale`; `counter_sale_line_costs` as in S3 #316 | pgTAP | same |
| 13 on hand 3, 2 reserved, till takes 2: posts with `reservation_override`; lookup names reserved qty; seller release 403 | pgTAP; `GET /admin/counter/lookup` field **DN**; `POST /admin/reservations/:id/release` seller 403 | pgTAP; integration; component | same; `s4-stock-flows.integration.test.ts`; `artifacts/store/src/__tests__/s4-counter-reservation-warning.test.ts` |
| 14 owner inbox lists today's till correction (seller, item, units); seller's inbox does not | `GET /admin/inbox` as owner and as seller; event kind **DN** | integration | `s4-stock-flows.integration.test.ts` |
| 15 void same Baku day only, reason (ST026), owner only; `needs_owner` from an earlier day voidable | `void_counter_sale`; boundary needs a clock seam (G-S4-1); seller 403 by API | pgTAP; integration | `s4_till.test.sql`; `s4-stock-flows.integration.test.ts` |
| 16 hold pick-up: one counter sale at agreed price, line, line cost, final payment, one `counter_sale` movement; hold fulfilled and linked; ST015 on shortfall | `fulfil_reservation` or its successor **DN**; payment rows see G-S4-3 | pgTAP | `s4_till.test.sql` |
| 17 `posting_date` on create or update → 400; old draft posts at post time | API 400 on `POST /admin/stocktakes` and `PATCH /admin/stocktakes/:id`; pgTAP movements carry post time | integration; pgTAP | `s4-stock-flows.integration.test.ts`; `supabase/tests/s4_stocktake.test.sql` |
| 18 count 5 at t1, sale 2 at t2, post writes −2, on hand 3; edit at t3 retakes time and system qty | needs ordered times inside one transaction (G-S4-2); `stocktake_line_snapshots` | pgTAP | `s4_stocktake.test.sql` |
| 19 zones add up; same zone or none ST009 until resolved; movement between first and last line ST009 | `location_note`; `stocktake_resolutions`; times per G-S4-2 | pgTAP | same |
| 20 full: uncounted list; post without confirm refused; with it each goes to 0; partial leaves them; screen tick | full/partial column and confirm **DN**; screen in `StocktakeVariancePage.tsx` or **DN** | pgTAP; component | same; `artifacts/store/src/__tests__/s4-stocktake-uncounted-list.test.ts` |
| 21 loss report per staff and kind, write-offs by reason, values = `stock_movement_costs` and amounts; seller/courier 403; no theft reason | report function **DN**; sums compared with the file's movements; reason list read from the source **DN** | pgTAP; integration; component | `supabase/tests/s4_loss_report.test.sql`; `s4-stock-flows.integration.test.ts`; `artifacts/store/src/__tests__/s4-loss-report-page.test.ts` |
| 22 two till sales of 1 unit at once ×20: one posts, one `needs_owner`, on hand 0, no 40P01 | two `dblink` sessions with `dblink_send_query` (extension not installed today **DN**) | pgTAP | `supabase/tests/s4_concurrency.test.sql` |
| 23 till sale vs order for 1 unit at once: one of the two allowed outcomes; available ≥ 0 through the order; no 40P01 | same harness | pgTAP | same |
| 24 assignment, sale B-then-A, stocktake post on A and B together ×20: no 40P01; lock order in DN | same harness; lock order checked by the auditor (G-S4-5) | pgTAP | same |
| 25 CI runs `verify_stock_integrity()` after the pgTAP step and fails on a row; negative control | broken on hand in a rolled-back test is reported; offline text test that `scripts/db/rebuild.mjs` runs the check after `STORE_TEST`; job proof only from the CI run | pgTAP; unit | `supabase/tests/s4_integrity_check.test.sql`; `artifacts/store/src/__tests__/invariant-s4-integrity-in-ci.test.ts` |
| 26 fuzz: 'order' reserves, `pg_temp.held` counts order holds, new assign/receive/not-returned/till-correction steps, step count updated | edit after rebase; see G-S4-4 on "available ≥ 0" | pgTAP | `supabase/tests/stock_quantity_fuzz.test.sql` |

Also required by `ledger-test-design`: one tenant-isolation case per new table or policy (courier units, the
order-hold link, any loss-report view) in the file of its area; new routes added to
`artifacts/api-server/tests/route-guard-table.ts` (receive: seller; not returned, waive, loss report: owner).

## Concurrency harness (AC22–24)
`dblink` sessions commit, so their fixtures are not undone by the file's `rollback`: each run uses its own variant
ids under the file's prefix, removes its rows at the end, and the file ends with the integrity check over that prefix.
A deadlock is detected by catching `40P01` from `dblink_get_result`; a sequential loop does not count.

## Negative controls
The owner's token does see the inbox event (AC14) and the loss report rows (AC21), so the seller checks do not pass
on empty data; the integrity check reports a deliberately broken on hand (AC25); the fuzz 'order' step still fails
if an order is placed with available below its quantity.

## Gaps for the BA
- **G-S4-1 (AC15).** "Sold 23:59 Baku, voided 00:01 Baku" needs `now()` at 00:01 Baku, but pgTAP runs in one
  transaction with a fixed `now()`. Testable only if the design note gives a clock seam (a timestamp argument or a
  settable setting) or the criterion accepts "sale dated the previous Baku day, void today" as the proof.
- **G-S4-2 (AC18, AC19).** The count time is `now()` (`trg_capture_stocktake_line_snapshot`, `captured_at` default)
  and movements take `now()`, so t1 < t2 < t3 are equal inside one test. The design note must say which clock
  each uses (e.g. `clock_timestamp()`), or the tests set times on the rows directly.
- **G-S4-3 (AC16).** A counter sale's payments must sum to `total_amount` (ST027, `chk_counter_sale_payments_sum`).
  "Sale at the agreed price" with "payment for the final amount" cannot both hold unless the deposit is a payment row
  or the sale total is the final amount; and "not a new payment on the pick-up day" names no report to check.
- **G-S4-4 (AC26 vs AC13).** "Available ≥ 0 after every step" conflicts with a till sale taking reserved units
  (§3, AC13), which leaves a deficit. Proposed reading: ≥ 0 after order and assignment steps; after a till sale the
  deficit equals the units sold with `reservation_override`.
- **G-S4-5 (AC24).** "Every S4 writer follows the lock order" is not provable by a test: the runs prove only the
  pairs they mix. Proof is the deadlock runs plus the auditor's read of each writer against the design note.
- **G-S4-6 (AC21).** "Each staff member's rows" does not say whose row a void (the seller who sold or the owner who
  voided) or a not-returned courier item (no courier on the order until S10; the owner marks it) goes on, nor the
  time zone of the Monday–Sunday week.
- **G-S4-7 (AC20).** Whether the owner's confirm of the "0 sayılacaq" list still holds if the list changes before
  posting (a receipt or sale moves an uncounted item) is not stated.

## Gap rulings (PM on the owner's delegation, 2026-12-13)
- G-S4-1 ruled: AC15 is tested with a sale whose posting time is set to the previous Asia/Baku day (rows set
  directly in the test); no clock seam.
- G-S4-2 ruled: AC18/AC19 tests set `captured_at` and movement times on the rows directly to order t1 < t2 < t3.
- G-S4-3 ruled: payments plus `counter_sales.deposit_amount` equal the total (design note §2); "not a new payment"
  means no payment row for the deposit on the pick-up sale.
- G-S4-4 ruled: as the design note restates AC26: no order step pushes available below 0; after a till sale the
  shortfall equals the units with `reservation_override`.
- G-S4-5 ruled: proven by the 20-round concurrent runs plus the auditor reading each writer against the lock-order
  table in the design note.
- G-S4-6 ruled: a void sits on the row of the seller who made the sale (the voiding owner is shown); courier items
  not returned sit on a "courier" row with no staff member until S10 puts a courier on the order; the week is
  Monday–Sunday in Asia/Baku.
- G-S4-7 ruled: the confirm must match the list as it is at posting; a changed list is refused (ST082) and shown
  again.
