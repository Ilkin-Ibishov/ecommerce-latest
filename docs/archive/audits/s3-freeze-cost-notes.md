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
- A line keeps the average at the moment it is rung up, also for a line held for the owner (`needs_owner`).
- A cost edit from the product form or the variant form is a correction with the note "Cost edited in the product
  form"; an import update uses "Product import". Saving the same cost (to 2 decimals) writes no correction.
- Errors for a negative cost and a correction without a note use ST018 (400), not 22023 (which the API answered
  as 500).
- `artifacts/supabase-types/src/database.types.ts` was regenerated from the local database; it also picks up
  drift that was already on main (messaging credentials, store signups, reservation keys).

## Not verified
- No screenshot of the new cost field and "Pulsuz" tick in the product and variant forms; checked by unit tests
  and code review.
- Concurrency (two sales at once on one variant) is S5.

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
6. Duplicating a product copies its cost as the new product's opening cost. Where: this file.
7. Box lines (no variant) keep no cost: S13. The margin report still reads movement costs, not the kept line cost:
   S8. Customer returns screens: S11. Where: spec, Out of scope.
8. A stocktake still accepts a posting date the owner sets in the past (not earlier than its counts), which §3
   ("no stock document is dated in the past") does not allow. Cost is not affected, because each movement's cost
   is computed once when it is inserted, from the state at that moment. Where: this file; S4 (count timing).
9. Issue #301 (low-stock signals per store) was closed in S1; nothing of it is left in S3.
