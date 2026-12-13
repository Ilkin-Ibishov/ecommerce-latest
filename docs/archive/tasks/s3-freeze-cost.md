# Slice S3: freeze cost

Status: done (merged with the S3 PR)
Plan row: `docs/planning/v1-slices.md` S3. Depends on: S2.

## Purpose
Every sale keeps the cost it had at the moment it was made, and nothing done later (a new receipt, a cost
correction, a cancelled receipt, a repair) changes a past sale's profit. Today a sale line holds no cost: the
cost lives in a projection (`stock_movement_costs`) that several functions delete and rebuild from a past date,
the owner's "cost" edit silently overwrites the average, and the API and an admin token can write the cost tables
directly. The owner gets profit figures that stay true; a seller can type an invoice cost without ever seeing it.

## Rules this slice builds
- §2 "A cost price is required when a product or variant is created … It is the opening average cost until the
  first goods receipt." and "Opening cost … is required … an import row without a cost is refused. Cost 0 is
  allowed only with an explicit "pulsuz" (free) tick" (audit #2, Q7).
- §2 "Price and cost may change at any time and change only what comes after. Each sale and order keeps, as made,
  its … unit cost … no later edit rewrites a past sale." §6 "Profit on each sale uses the unit cost kept on that
  sale (the weighted average purchase cost at that moment)" (audit #1, Q1).
- §3 "Every quantity change writes one immutable movement … No other way." and "No stock document is dated in the
  past in v1" (audit #6).
- §3 "Goods receipts add stock at the entered cost; extra costs (transport) are spread over lines by value. A
  confirmed receipt is never edited, only cancelled and re-entered. A cancel is allowed only while all its quantity
  is still on hand; otherwise the screen lists the short items and nothing changes" (audit #16, #17).
- §1 "A seller types a goods receipt's invoice cost but never sees average cost or margin: cost fields are
  write-only for sellers" and roles note: a seller enters and confirms a goods receipt; cancelling one is owner only.
- Audit #4 (owner cost correction), #21 (cost after negative stock), 4-decimal cost: no bible line yet; the BA
  rulings below add them to §3 in this slice's PR.

## Acceptance criteria
1. Given a product or variant created through the API or `admin_save_product` without a cost, then it is refused
   (400 / ST060) and nothing is saved. Given cost 0 on a stock-tracked variant without the free tick, then it is
   refused with ST061. Given cost 0 with the free tick, or cost 0 on a variant that does not track stock, then it is
   saved. An import row without a cost is refused and named in the import's errors.
2. Given a counter sale or an online order line posted while the average cost is A, then the line keeps
   `unit_cost = A` (4 decimals). For a variant that does not track stock, the line keeps that variant's cost.
3. Given a sale line with a kept cost, when a later receipt at another cost, a cost correction or a receipt cancel
   happens, then the line's `unit_cost`, its movement cost row and the margin report for that sale do not change.
   An attempt to change a kept `unit_cost` is refused (ST062).
4. Given any posted movement, then exactly one cost row exists for it, written when it was posted; posting any
   later movement never deletes or rewrites an earlier cost row, and an update or delete of a cost row is refused (ST062).
5. Given a goods receipt whose `posting_date` was set in the past, when it is posted, then its movements and cost
   rows carry the posting time (now), not the past date.
6. Given the API role, an owner's token or a seller's token, when they insert, update or delete rows of
   `stock_movement_costs` or `variant_costs` directly, then it is refused; cost changes happen only through the
   database functions. `verify_stock_integrity` reports no rows on a store built by the seed and the tests.
7. Given the owner, when they correct a variant's cost to C with a note, then the average becomes C for every
   movement and sale after it, a correction record keeps the old and new cost, the note and the owner, and earlier
   rows are unchanged. A seller's call is refused (403).
8. Given a posted receipt whose quantity is still all on hand, when the owner cancels it, then stock goes back and
   the average returns to what it was before that receipt (when nothing else came in since) or is recomputed
   without that receipt's units at its cost. Given an item that is short, then the cancel is refused with ST008,
   the answer lists each short item with on-hand and received quantity, and nothing changes. A seller cannot cancel.
9. Given a receipt with extra costs X, when it is posted, then X is spread over its lines by line value and each
   movement's unit cost is the invoice cost plus its share, so the receipt's cost rows add up to invoice total + X.
10. Given a store that allows negative stock and a variant at 0 with average A, when a sale takes it to −2, then
    the sale keeps A; when a receipt of 10 at cost R then arrives, then the 2 sold units keep A and the average
    becomes R for the 8 on hand.
11. Given a seller, when they add or edit a receipt line with an invoice cost, then the cost is saved (the owner
    sees it), and no answer to the seller contains it. A seller can confirm (post) a receipt.

## Suggested approaches
- Compute cost once, when the movement is inserted, from the variant's current state (an `AFTER INSERT` trigger
  or one posting function every writer calls), so no writer can skip it and no writer rebuilds history.
- Keep the current average and its basis on `variant_costs` at 4 decimals; corrections then need no fake movement
  (a movement's quantity can never be 0).
- Freeze `unit_cost` on `counter_sale_lines` and `order_items` from the same computation, set once.

## Out of scope
- Margin report reading sale documents instead of movement costs, and services (no stock) in profit: S8.
- Customer returns at the original line cost and returns screens: S11. Box (assembly) cost: S13.
- Seller receipt screen redesign beyond the cost field: canvas work (P). Stock flows (reserve, courier): S4.
- Concurrency proof on real Postgres: S5.

## Owner questions
None. Rulings the BA made under the owner's delegation (2026-12-13) are in `docs/rules/03-stock.md` and the
slice notes: cost correction is forward only and owner only; after negative stock the short units keep the old
average and the average restarts at the receipt cost; cost kept at 4 decimals, shown at 2; a service (no stock)
may have cost 0 without the tick.
