# Audit: claude/s4-stock-flows (counts, losses, cost guard, proof)
Spec: docs/archive/tasks/s4-stock-flows.md   Reviewed: c9d2c9f61dc73ce4b7fbe430e092677e662a7c49   Date: 2026-12-14

Scope of this half: stocktakes (AC 17–20), loss report (AC 21), the cost engine guard and import cost (#321), the
receipt cancel owner check and lock order, the `post_goods_receipt` / `restock_legacy_order` lock order, and the proof
(AC 22–26: `verify_stock_integrity`, `scripts/db/verify-integrity.sql`, `scripts/db/rebuild.mjs`, CI,
`s4-concurrency.integration.test.ts`, the fuzz test), plus S3 leftovers 8, 14, 15, 16. Orders, courier units and the
till are covered by the other auditor. The design note and the builder notes were not read.

Every database scenario below was run on the local Supabase inside `BEGIN … ROLLBACK`; nothing was kept.

## Verdict
FIX — two ways remain for stock to be wrong on posting: an opening count still takes units in at cost 0 without the
"pulsuz" tick (#321), and a full count zeroes stock that arrived after the owner ticked the "0 sayılacaq" list,
which the rules say must be refused. The rest of the slice held up.

## Findings

### 1. An opening count brings units in at cost 0 without the free tick  [severity: major]
- Where: `supabase/migrations/20261214120300_post_stocktake_s4.sql:155-158` (the #321 pre-check counts any
  `stocktake_opening_costs` row, and any non-null `opening_cost`, as a cost, 0 included);
  `20261214120300_post_stocktake_s4.sql:166-174` (writes `opening_cost = 0`, `avg_cost = 0` and leaves
  `cost_is_free` false); `supabase/migrations/20261214130100_cost_engine_refuses_stock_in_without_cost.sql:75-81`
  (an `opening_balance` with a non-null `opening_cost` sets `v_from_avg` false, so the guard at :117 never runs);
  `artifacts/api-server/src/routes/admin/stocktakes-shared.ts:95` (`opening_unit_cost: z.number().finite().min(0)`,
  the body has no free tick).
- Failing scenario: a tracked variant with no cost row. The owner opens an opening count, counts 5, and sends
  `POST /admin/stocktakes/:id/opening-costs` with `opening_unit_cost: 0`, then posts. Result (proved in a rolled-back
  transaction): on hand 5, `variant_costs.opening_cost 0.00`, `avg_cost 0.0000`, `cost_is_free false`, movement
  `opening_balance` with `unit_cost 0.0000`. The five units then sell at cost 0. The same variant afterwards passes
  the API pre-checks (`variantHasCost` and the stocktake pre-check both accept `opening_cost IS NOT NULL`) and is
  refused only by the engine's raw ST060 without the item list.
- Invariant or spec clause violated: #321 "a variant with no cost must not take stock in at cost 0 without the
  explicit 'pulsuz'/free tick; opening cost is required"; rules §3 "the opening cost is required and 0 only with the
  explicit 'pulsuz' tick" (quoted in the 130100 header).

### 2. A full count zeroes stock that came in after the owner ticked the list  [severity: major]
- Where: `supabase/migrations/20261214120300_post_stocktake_s4.sql:133-139` (the confirm is compared as a set of
  variant ids only), `:140-143` (each listed item gets `-on_hand` as it is at posting);
  `artifacts/store/src/pages/admin/stocktake-variance/uncounted.ts` `postStocktakeInit` (sends ids only).
- Failing scenario: full count; item AUD-1 counted 4; item AUD-2 not counted, on hand 3. The owner opens the review
  page, sees "AUD-2: 3 → 0" and ticks. Before the owner presses Post, a goods receipt of 10 AUD-2 is posted (on hand
  13). The owner posts with `confirmed_uncounted: [AUD-2]`. Result (proved): posting succeeds and writes
  `-13` "Stocktake correction … (not counted, set to 0)"; on hand 0. Ten units that were just received and are on the
  shelf are written off as a count loss, and the loss report shows −13 for the owner. A sale that lowers a listed
  item without taking it to 0 is not refused either (the item still ends at 0, but the posted loss differs from the
  list the owner ticked).
- Invariant or spec clause violated: rules §3 "If the list changes between the owner's tick and posting (a sale or a
  receipt moved an item), posting is refused and the new list is shown for a new tick"; AC 20 "posting without the
  owner's explicit confirm of that list is refused". The pgTAP case (s4_stocktake_full, "once v3 has stock") covers
  only an item joining the list, not a listed item whose quantity changed.

### 3. A goods receipt at unit cost 0 brings units in at 0 without the tick  [severity: minor]
- Where: `supabase/migrations/20261214130400_post_goods_receipt_lock_order.sql:42-49` (ST005 refuses only NULL or
  negative), `20261214130100_cost_engine_refuses_stock_in_without_cost.sql:52-55` (receipt cost taken as given, no
  guard); `lib/api-spec/openapi.yaml` receipt line `unit_cost` `minimum: 0`.
- Failing scenario: a tracked variant with no cost; a receipt line of 4 at `unit_cost 0` is posted. Result (proved):
  on hand 4, `avg_cost 0`, `cost_is_free false`, movement cost 0. The engine then refuses the next adjustment in on
  the same item (ST060), so the item is treated as "no cost" for adjustments but already holds 4 units at 0.
  The 130100 header exempts receipts on purpose ("carry their own cost"); this is recorded because the brief's #321
  summary reads "by any path", and an owner can type 0 here with no tick, as in finding 1.
- Invariant or spec clause violated: #321 "must not take stock in at cost 0 without the explicit free tick".

### 4. An opening count rewrites an opening cost that was already set, and the running average, with no record  [severity: minor]
- Where: `supabase/migrations/20261214120300_post_stocktake_s4.sql:166-174` (`ON CONFLICT … DO UPDATE SET
  opening_cost, avg_cost, cost_price`); no check that the variant has no opening cost or no movements. Carried from
  S3 (`20261213210420_stocktake_cost_once.sql:111-123`) into the S4 rewrite.
- Failing scenario: `set_opening_cost(v, 5)`, 2 units in at 5. The owner then posts an opening count of 5 with
  opening cost 3. Result (proved): `opening_cost 3.00`, `avg_cost 3.0000` over all 5 units; the 2 units bought at 5
  are revalued to 3 (stock value 15 instead of 19), and no `correct_variant_cost` record or note exists.
- Invariant or spec clause violated: `set_opening_cost` (20261213210500:129) "Set once, on a new variant. Any later
  change is a correction, which keeps a record and a note" (ST062).

### 5. The review page and `post_stocktake` disagree after a count line is edited  [severity: minor]
- Where: `artifacts/api-server/src/lib/stocktake-variance.ts:250-256` (snapshot of the latest line by `created_at`),
  `:267-275` (movement window from line `created_at`), `:306-309` (zones decide the status; `has_interleaved` never
  makes it a conflict); against `20261214120300_post_stocktake_s4.sql:55-68` and `:104-111`, which use the
  snapshots' `captured_at` (moved by the re-snapshot, 20261214120100). `lib/stocktake-variance.ts` is not in the
  diff.
- Failing scenario: on hand 10. Zone A line counted 3 at t1, zone B line counted 7 at t2, a till sale of 2 at t3,
  zone A edited to 1 at t4 (re-snapshot 8). The API window is t1..t2 with no movement, status `sum_defaulted`,
  `unresolved_conflicts_count 0`, so Post is enabled; `post_stocktake` sees the sale inside t2..t4 and refuses ST009.
  After the owner resolves with a sum of 8, the page shows variance 8 − 10 = −2 (snapshot of line B), while posting
  writes 8 − 8 = 0. The owner approves a number that is not the one posted.
- Invariant or spec clause violated: rules §3 "Changing a line's quantity takes its time and the system quantity
  again … an item that moved between its first and last count need[s] the owner's resolution"; AC 19.

### 6. Zones are compared as typed text, so the same shelf in different case counts twice without resolution  [severity: minor]
- Where: `supabase/migrations/20261214120300_post_stocktake_s4.sql:64` (`count(DISTINCT NULLIF(btrim(location_note),
  ''))`, case- and inner-space-sensitive); the API's `stocktake-variance.ts:306-309` does the same.
- Failing scenario: two counters count the same 5 units on one shelf, one types "Rəf 1", the other "rəf 1". The
  lines are treated as two zones, sum to 10, no resolution is asked, and posting writes +5 over a snapshot of 5.
- Invariant or spec clause violated: rules §3 "lines in the same zone or with none … need the owner's resolution".

### 7. A count line's snapshot does not wait for a till sale in flight  [severity: minor]
- Where: `supabase/migrations/20261214120100_stocktake_line_resnapshot.sql:16-18` (new re-snapshot) and the unchanged
  insert trigger `trg_capture_stocktake_line_snapshot` read `product_variants.on_hand` with no `FOR SHARE`.
- Failing scenario: on hand 7. A till sale of 2 has locked the variant and written its movement but not committed
  (the customer already has the 2). A counter saves a line of 5 at that moment: the snapshot reads the committed 7.
  The sale commits (on hand 5). Posting writes 5 − 7 = −2, on hand 3; the shelf holds 5. A `FOR SHARE` read would wait
  for the sale and snapshot 5. Narrow timing, but the till is meant to keep selling during a count.
- Invariant or spec clause violated: AC 18 "posting writes −2 and on hand is 3" holds only when the sale committed
  before or after the count, not across it; rules §3 "movements after that time are added to the expected quantity".

### 8. A receipt cancel ignores order holds and leaves an order that can never be assigned  [severity: minor]
- Where: `supabase/migrations/20261214130300_reverse_goods_receipt_owner_and_lock_order.sql:59-75` (the short check
  compares on hand with the received quantity only; active `order_hold` reservations are not read).
- Failing scenario: receipt of 5 posted (on hand 5); an online order for 5 is placed (hold 5, available 0); the owner
  cancels the receipt. Result (proved): cancel succeeds, on hand 0, 5 still held (available −5); moving the order to
  `courier_assigned` is refused ST070 with on hand 0, needed 5. The customer's order was accepted against stock that
  the owner then returned to the supplier, and nothing told the owner.
- Invariant or spec clause violated: rules §3 "Placing an online order always needs available stock"; "A cancel is
  allowed only while all its quantity is still on hand; otherwise the screen lists the short items" (the promised
  units are not free to return).

### 9. The AC 23 race test does not show that both outcomes happen  [severity: minor]
- Where: `artifacts/api-server/tests/s4-concurrency.integration.test.ts:80-97`.
- Failing scenario: if PostgREST always serves one of the two calls first (for example the order, which needs one
  fewer round trip), every round takes the same branch and the `ST014` branch (or the `reservation_override` branch)
  never runs; the test still passes. The comment says "both outcomes come up over the rounds", but nothing counts
  them.
- Invariant or spec clause violated: AC 23 "either the order is refused (ST014) and the sale posts, or the order is
  reserved and the sale posts with `reservation_override`"; the proof covers only the branch that occurred.

## Checked and found sound
- AC 17: create and edit refuse any body with a `posting_date` key (400, `postingDateProbe`); the ST081 trigger
  refuses a typed date on insert or change; an old draft with a date posts at `now()` and its movements carry it.
- AC 18: delta = counted − latest snapshot, applied to on hand at posting; re-snapshot fires only on a change of
  `counted_quantity`, takes on hand and `now()`, uses the line's own `store_id`; the posted-document guard locks the
  stocktake row `FOR SHARE`, so a line edit cannot slip in under a posting.
- AC 19 in the database: distinct zones add up; same zone or none refused; movement between first and last
  `captured_at` refused; ST011 stale resolutions and ST013 still enforced.
- AC 20: uncounted list = tracked, on hand ≠ 0, no line, store-filtered after `assert_row_in_store`; an item joining
  the list after the tick is refused (ST082 with the list in DETAIL); the UI keeps Post disabled until the tick and
  shows the new list on ST082.
- #321 elsewhere: the engine guard refuses stock in at a 0 average without the tick for adjustments, count-ups,
  import and opening balances with no opening cost; the stock adjust route, the quick stock edit and the stocktake
  pre-check refuse with ST060 and the item list; the import refuses a stock rise on an item with no cost unless the
  row carries a cost (a cost 0 without the tick then fails at the engine). Customer returns use the order line's
  kept cost; S3's backfill gave every old order line one, so `restock_legacy_order` returns at the cost the units left
  at.
- Write-off reasons: six codes, no theft, required on the stock adjust route and the quick stock edit; the quick edit
  only lowers stock on a write-off; the stored note is `code` or `code: text`, which the loss report parses.
- AC 21: `get_loss_report` is owned by `store_api` (no BYPASSRLS), every table it reads has `store_api_scope`, the
  courier balances view is `security_invoker`; no-store and other-store calls read nothing; Baku day bounds
  (`AT TIME ZONE 'Asia/Baku'`) and the Monday–Sunday default match on API and page; the route and page are owner only;
  kinds are not added together in the totals.
- S3 item 8 (typed past date) closed by AC 17. Item 14: `posted -> needs_owner` now only in the transaction that wrote
  the sale (`created_at = now()`), and `created_at` cannot be changed on a posted sale. Item 15:
  `reverse_goods_receipt` refuses an actor who is not the owner of the receipt's store (ST076). Item 16: variants of the
  receipt are locked by id before the short and Cin7 checks; a concurrent sale is either seen or waits.
- Lock order: `post_stocktake` (stocktake → variants by id, a full count all tracked variants of the store → cost rows),
  `post_goods_receipt`, `reverse_goods_receipt` and `restock_legacy_order` (variants by id before the first movement,
  inserts by variant id). The till reads reservations without locking them, so it cannot cycle with assignment
  (order → holds → variants).
- `verify_stock_integrity`: refuses a call with no store (42501) instead of reading nothing; the two new checks fire
  in the rolled-back test (`verify_stock_integrity_reports.test.sql`), which breaks on hand, a cost row, a hold and a
  courier balance and sees each reported. `scripts/db/verify-integrity.sql` loops every store under its own claims and
  raises on any row; `rebuild.mjs` runs it after the pgTAP tests and after the API tests and throws on a non-zero exit;
  `schema-replay.yml` runs `pnpm db:rebuild --check` without `--skip-api`. Note: after the pgTAP run the database is
  empty (every file rolls back), so that first run proves only the wiring; the run after the API tests reads real
  rows. Run here against the local database: "verify_stock_integrity: no rows in any store".
- Fuzz (AC 26): orders reserve with on hand unchanged and are allowed only when available ≥ quantity whatever the
  flag; assignment takes stock out; cancel releases before and puts units with the courier after; receive, not
  returned and till correction steps exist; on hand, available and integrity are checked after every step; the "every
  kind of step ran" count is 14, which equals the distinct step names.
- Concurrency (AC 22, 24): two service-role clients, no Express retry, 20 rounds; deadlock (40P01) asserted absent and
  integrity checked per round on the round's items; runs in CI's api-integration project.
- SECURITY DEFINER functions in scope set `search_path`; new functions revoke PUBLIC/anon/authenticated and grant only
  `store_api` and `service_role`; trigger functions are revoked from client roles.

## Checks run
typecheck: pass (`pnpm run typecheck`, exit 0)   tests: pass (`pnpm test:unit`: 188 files, 1424 tests passed)
audit:invariants: pass (36 checks ok, "All invariant checks passed.")
Not run: the pgTAP suite and the API integration tier (`s4-concurrency`, `s4-stocktake`), which run in CI's schema
replay and integration-e2e jobs. Database scenarios for findings 1–4 and 8 were run in rolled-back transactions on
the local Supabase.
