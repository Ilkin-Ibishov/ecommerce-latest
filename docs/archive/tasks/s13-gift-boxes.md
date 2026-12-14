# Slice S13: gift boxes

Status: active
Plan row: `docs/planning/v1-slices.md` S13. Depends on: S3 (freeze cost), S6 (till payments). Rules: `docs/rules/11-bundles.md`;
reasoning and worked numbers: `docs/design-notes/bundles.md`. Design: `docs/archive/design-notes/s13-gift-boxes.md`.

## Purpose
A shop designs a gift box (for example a New Year box: teddy, perfume, candle, card and wrapping), prepares boxes ahead
in batches and sells a prepared box like any single item, online and at the till. Today a "bundle" is a till-only
price over loose parts, with no stock of its own; it is assembly at the till, which the rules now forbid. After S13 a
box is a product of kind "bundle" with one stocked variant, a fixed parts list, its own stock and its own average
cost, and each sale keeps how one box's price and cost split over its parts, so returns (S11) and reports (S8) can
use it.

## Rules this slice builds (§11)
- Box product, parts list (2–20 lines, qty 1–99, at least one stocked part, services allowed, no box in a box, no
  variants), parts list locked while the box has stock or an open batch.
- Batches: owner plans N and the stocked parts are reserved all or none; owner or seller confirms finished boxes in
  steps (parts out, boxes in at Σ part cost); damaged parts written off from the reservation; owner closes (unused
  parts released) or cancels a batch with no box confirmed.
- Owner breaks boxes back into parts; the gap is an assembly loss.
- Sale keeps the one-box price split (list price × qty, qəpik, largest remainder, ties to the earlier part) and the
  cost weights; a box at 0 is not sold at the till; a seller never sells a box below its price.
- Coupons skip box lines; a minimum order counts the whole cart; a fixed coupon is capped at the other lines.
- Till adds a box as one line with its parts listed under it; the receipt prints the parts without prices.

## Acceptance criteria
pgTAP in `supabase/tests/s13_gift_boxes.test.sql`; API in `artifacts/api-server/tests`; screens and pure logic by unit test.

**Box and parts**
1. The owner creates a box (name, price > 0, optional SKU and barcode, 2–20 parts): one product of kind `bundle` with
   one variant (stocked, on hand 0) and the parts list. Fewer than 2 or more than 20 lines, qty outside 1–99, a part
   listed twice, no stocked part, a part that is itself a box, or a service part with no cost is refused (ST130).
   A seller gets 403.
2. The parts list and the box's single variant cannot change while the box has stock or an open batch (ST131). A
   variant used in a parts list cannot be deleted. A second variant is never added to a box (ST130).

**Batches**
3. Planning N boxes reserves N × qty of every stocked part, all or none. When a part is short nothing is reserved
   (ST132) and the screen gets the most boxes possible and the short parts. Only the owner plans.
4. Reserved parts lower "available" everywhere (till, online, holds), stay on hand, and do not show in the holds list.
5. Confirming k boxes (owner or seller), in one transaction: stocked parts out (`assembly_consume`, k × qty, at their
   average now), service parts at their cost, boxes in (`assembly_produce`, k, unit cost = Σ of those ÷ k), the
   reservation lowered by k × qty. Confirmed + lost ≤ planned (ST133). The same idempotency key twice counts once.
6. Worked numbers: parts 18.00 + 12.00 + 8.00 + service 1.00 → 10 boxes at 39.00; a part's average then rises by
   1.00 and 7 more boxes come in at 40.00 → box average (390.00 + 280.00) ÷ 17 = 39.4118 (4 decimals).
7. A damaged part while preparing is written off (`damage_write_off`) from the reservation; the batch's possible
   boxes drop. More than reserved is refused (ST133).
8. Only the owner closes a batch (the rest of the reservation is released) or cancels one with no box confirmed
   (ST134 otherwise). A closed or cancelled batch takes no more confirms (ST134).

**Breaking**
9. Only the owner breaks k boxes (k ≤ box stock not reserved, ST135): boxes out (`assembly_break`) at the box
   average, stocked parts back (`assembly_break`) at their current average, services used up; the assembly loss
   (box cost out − parts value in) is kept on the break row. Example 39.41 − 39.00 = 0.41 per box.

**Selling**
10. A box sells as one line of its variant (online and at the till) and freezes its average cost on the line (S3).
11. Each box sale line keeps its parts: variant, qty per box, list price, the one-box share of the charged price
    and the part's cost at the sale (the cost weight). 65.00 over 30/25/15/5 → 26.00, 21.67, 13.00, 4.33; all list
    prices 0 → split by quantity. Online order lines keep the same.
12. At the till a box line takes at most the box's on hand: more is refused (ST136), whatever the store's
    negative-stock setting, and no box ever goes below 0 by any movement. A seller's box line below its price is
    refused (ST137); the owner may cut it.
13. Coupons: a 10% coupon on box 65.00 + mugs 29.00 takes 2.90; a fixed coupon is capped at the non-box lines; the
    minimum order counts the whole cart.

**Screens**
14. Gift boxes page (owner; sellers see boxes and batches and confirm): list of boxes with stock and average cost;
    create a box; a box page with the parts, "bought separately" and saving, open batches (plan with the most
    possible shown, confirm, damaged part, close, cancel) and break.
15. The till finds a box by barcode or search like any item, shows its parts under the line, and the receipt lists
    them without prices. The old till bundle buttons are gone.

## Not in this slice
- Returns and refusals of boxes by parts (S11 uses `sale_line_parts`); box rows in reports and the loss report (S8).
- A hidden part blocking new batches: products have no hidden flag yet (`docs/rules/02-*.md`), so nothing to check.
- Box parts shown on the storefront product page and the "bought separately" badge there; the stocktake screen
  notice about open batches.
- Moving old till bundles (`bundles` table) into box products: no production store exists; the old table stays for
  old sale lines and the old admin page is removed.
