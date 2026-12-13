# S3 freeze cost: builder notes

Spec `docs/archive/tasks/s3-freeze-cost.md`, design note `docs/archive/design-notes/s3-freeze-cost.md`, QA plan
`docs/archive/audits/s3-freeze-cost-qa.md`.

## Gaps
None open. The BA rulings this slice needed (correction forward and owner only, negative stock, 4 decimals,
service cost 0, seller confirms but cannot cancel) are in `docs/rules/03-stock.md`.

## Blocked
- Nothing blocks the slice. G1 was delegated by the owner on 2026-12-13; G4 (demo) and the merge need his word.

## Assumptions
- Sale-line cost lives in owner-only tables (`counter_sale_line_costs`, `order_item_costs`), not in columns on the
  line tables: a seller's token reads those tables directly (invariant `no-cost-column-on-staff-tables`). The
  spec's "the line keeps `unit_cost`" is met by the side row.
- A line keeps the average at the moment it is rung up. A till line held for the owner because stock was short
  (`needs_owner`, reason `on_hand`) takes the average at the owner's approval, and its movement goes out at that
  cost: the spec's AC2 "posted" holds as written [Ilkin 2026-12-13, #316].
- A cost edit from the product form or the variant form is a correction with the note "Cost edited in the product
  form"; an import update uses "Product import". Saving the same cost (to 2 decimals) writes no correction.
- Errors for a negative cost and a correction without a note use ST018 (400), not 22023 (which the API answered
  as 500).
- `artifacts/supabase-types/src/database.types.ts` was regenerated from the local database; it also picks up
  drift that was already on main (messaging credentials, store signups, reservation keys).

## Audit (auditor agent, 2026-12-13) and fixes
Verdict before fixes: FAIL. Each finding has a pgTAP test in `supabase/tests/s3_freeze_cost.test.sql`.
1. Blocker: a receipt cancel after sales could take the average to 0. Fixed: the cancel takes units out at the
   receipt's frozen cost; with nothing in since, the average goes back to before that receipt; a weighted result
   of 0 or less keeps the current average. Cost rows get an insert order (`seq`) for "before" and "since".
2. A posted receipt's extra costs could be edited. Fixed: `goods_receipt_costs` is draft-only (55000).
3. A parked sale's line kept the ring-up cost but its movement took the cost at posting. Fixed: both now take the
   average at the owner's approval (#316); see Assumptions.
4. Extra costs did not add up to the cent. Fixed: `receipt_line_landed_total` rounds the running total.
5. A correction to 0 skipped the free tick. Fixed: ST061, `cost_is_free` on the variant update API and form.
6. `set_opening_cost` could be called again on a variant without movements. Fixed: it is set once (ST062).
7. A stocktake can still carry a past posting date: open item 8 (S4).
8. A correction and a sale could interleave. Fixed: the correction locks the variant row like a sale does.
9. Found while preparing screenshots: a seller had no cost input and no Post button on a draft receipt, so the
   seller half of AC11 worked only through the API. Fixed: a write-only invoice-cost input for the seller and Post
   for every role on a draft. The seller's receipt answers no cost key, not even whether a line has a cost (S2);
   the field marks only the lines saved in this visit, and posting refuses a missing cost (ST060).
10. Found by the coordinator's deep check: cancelling a receipt gave a wrong average in two cases. With two lines
   of one item on one receipt (5 at 10 on hand, then 2 at 4 and 2 at 8), the cancel left 8.29, not 10. After
   sales (10 at 1, 10 at 10, 9 sold, cancel the receipt at 1), the one unit left got 50.50, above any price
   paid. Fixed: `receipt_cancel_average` replays the item's rows after the receipt without it, and the cancel row
   keeps that average; `seq` now follows posting order for old rows too. Then Ilkin chose the Cin7 rule (§3,
   decisions.md): once any unit went out after the receipt, the cancel is refused (ST063, 409
   `receipt_goods_moved_out`) and the screen points to a cost correction. pgTAP covers the two-line cancel, the
   refusal after sales, a later receipt cancelled first, and two invariants (no negative average or value; the
   average of goods on hand lies between the prices paid). The API and the screen message have tests too.
11. #315: a copied product got the source's 2-decimal cost, or cost 0 without the free tick. Fixed: each copied
   variant opens at its source's average through `set_opening_cost`; with no source cost there is no cost row,
   an edit writes none, and the owner's first cost on the copy becomes its opening cost (API). Tests:
   `s3_duplicate_cost.test.sql`, `s3-duplicate-cost.integration.test.ts`.
12. #316 and the merge of main: the stock fuzz test (#314) expected a receipt cancel after sales to pass; its
   model now follows the Cin7 rule from its own log of outs.
13. Final audit on the full head (auditor agent): FAIL with 1 major and 4 minor findings. Fixed: a voided sale and
   the cancel of another receipt (earlier or later) no longer block a receipt cancel (tests in
   `s3_freeze_cost.test.sql`; the fuzz model matches). Recorded, not fixed here: the major one (open item 6,
   issue #321) and three minor ones (open items 14 to 16).

## Not verified
- No screenshots: this workspace cannot download a browser. The screens are checked by component tests
  (`s3-seller-receipt-cost.test.ts` renders the seller receipt line) and the owner should look at them at G4.
- Concurrency (two sales at once on one variant) moved to S4 with the rest of S5.

## Open items for later (not this slice)
1. The admin forms have no field for the correction note; the API takes `cost_note`, the form sends the default
   note. Where: this file; next touch of the product form (S12).
2. The import template (`TEMPLATE_CSV`) does not show the `cost_free` column, though the parser reads it (aliases
   `costfree`, `pulsuz`). Where: this file; S12 (import, #270).
3. Error 42501 from the database is not mapped in `db-error.ts` (would answer 500); the API checks the role before
   the call, so no route reaches it today. Where: this file.
4. Old sale lines were backfilled from the projection that past replays may already have rewritten; that history
   cannot be recovered. Where: design note, Trade-offs.
5. `recompute_variant_cost` stays only as a repair tool behind `inventory.allow_cost_replay`; no writer calls it.
   Where: design note.
6. A variant with no cost row (made before S3, or a copy whose source had no cost) can take stock in through an
   adjustment, a stocktake or an import at cost 0 without the free tick, and sells at 0 (the engine reads a missing
   cost as 0). A guard in the engine broke about 10 test fixtures and touches S4 flows, so S4 asks for the cost at
   those entry points. Where: this file; issue #321; S4.
7. Box lines (no variant) keep no cost: S13. The margin report still reads movement costs, not the kept line cost:
   S8. Customer returns screens: S11. Where: spec, Out of scope.
8. A stocktake still accepts a posting date the owner sets in the past (not earlier than its counts), which §3
   ("no stock document is dated in the past") does not allow. Cost is not affected, because each movement's cost
   is computed once when it is inserted, from the state at that moment. Where: this file; S4 (count timing).
9. Issue #301 (low-stock signals per store) was closed in S1; nothing of it is left in S3.
10. If a cancel after sales is ever needed (pilot feedback), the Odoo rule is the next step: goods go out at the
   current average and the difference is kept on its own cost-difference line, shown in the S8 report. Where:
   this file; decisions.md (2026-12-13, Cin7 row).
11. `goods-receipts-post-route.integration.test.ts` sometimes answers 409 locally when it runs beside the other
   stock test files; it fails the same way without this change (1 of 5 runs) and passes alone and in CI. Where:
   this file; issue #317.
12. The repair tool `recompute_variant_cost` still rounds each row's total on its own (it does not use
    `receipt_line_landed_total`); it only runs by hand. Where: this file.
13. `set_opening_cost` checks no role: anyone who may create a variant sets its first cost once. Where: this file.
14. A posted services-only till sale can be set back to `needs_owner` by a direct table write with the service
    role and then repriced at approval. No API route does this. Where: this file.
15. `reverse_goods_receipt` has no owner check inside the database (it had none before S3); the API route checks
    the owner role. Where: this file.
16. The Cin7 check and the cancel run in one function, but no test runs a sale and a cancel at the same moment;
    an order cancel (no link to its order's out) still counts as an out for the receipt cancel. An unchanged save
    on a variant with no opening cost and no movements now sets the opening cost. Where: this file; S4
    (concurrency).
