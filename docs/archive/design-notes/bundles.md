# Bundles (gift boxes): model, rules and worked numbers

Status: model set by Ilkin 2026-12-13 (the shop designs boxes and prepares them ahead; prepared boxes have their own
stock; preparing is its own process). Details decided by Claude on delegation; Ilkin confirmed owner-only planning, no sale at 0 and the locked
parts list; he may veto any other point. Rules
live in `docs/business-rules.md` §11; this note holds the reasoning and the worked numbers.

Contents (grep a heading to jump):

- The model
- Running example: "Yeni il qutusu", price 65.00
- 1. Preparing boxes (assembly batch)
- 2. Breaking boxes back into parts
- 3. Revenue split (reports, partial returns, partial refusals)
- 4. Discounts, coupons, above-standard price
- 5. Returns and refusals
- 6. Changes to parts and boxes
- 7. Counter, receipts, stocktake, reports
- Concurrency
- Data changes
- Riskiest calculations to test first

## The model

A bundle is a product of kind "bundle" (photos, category, price, SKU, barcode) with a fixed recipe of parts, sold
online and at the counter. The customer never builds a box: the shop chooses the parts (for example a New Year box)
and prepares boxes in batches. A prepared box is stock of its own, sold like any single item. This replaces the
earlier "no own stock, availability from the scarcest part" model and the M3a till tagging. It meets the "real
assembly" trigger in `docs/tasks/warehouse-roadmap.md` (`assembly_consume` / `assembly_produce`, frozen part cost).
`lib/counter-pricing` `allocate()` (largest remainder in qəpik) stays the one split function.

## Running example: "Yeni il qutusu", price 65.00

| Part | Qty | List price | Cost (WAC) | Kind |
|---|---|---|---|---|
| Teddy ayı | 1 | 30.00 | 18.00 | stocked |
| Ətir · Vanil | 1 | 25.00 | 12.00 | stocked |
| Şam · Yeni il | 1 | 15.00 | 8.00 | stocked |
| Açıqca və qablaşdırma | 1 | 5.00 | 1.00 | service, not returnable |
| **Sum** | | **75.00** | **39.00** | |

"Bought separately" shows 75.00, saving 10.00 (−13%). Margin 65.00 − 39.00 = 26.00 (40%).

## 1. Preparing boxes (assembly batch)

1. **Plan.** The owner opens a batch: box, N, optional "ready by" date and who prepares it. Saving reserves N × qty of
   every stocked part (on hand stays, available drops). If parts are short, the screen shows the most boxes possible
   and the short parts; the owner lowers N or receives goods first. Example: Teddy 24 available, Ətir 18, Şam 30 →
   at most **18 boxes**; the owner plans 18.
2. **Prepare and confirm.** Owner or seller records boxes as they are finished, in as many steps as needed ("10
   ready" today, "7 ready" tomorrow). Each confirm, in one transaction: parts out (`assembly_consume`, k × qty at
   their WAC now), service parts out at their fixed cost, boxes in (`assembly_produce`, k boxes at unit cost = Σ
   those costs), reservation lowered by k × qty.
3. **Damaged part while preparing.** Recorded on the batch: written off as damaged from the reservation (Ətir 1 broken
   → write-off 12.00, the batch can now finish at most 17). The owner may add stock to the reservation if available.
4. **Close.** Only the owner closes a batch; the unused reservation is released (1 Teddy and 1 Şam above). A batch
   with no box confirmed can be cancelled instead. Nothing closes by itself (§1); an open batch shows on Today, with
   its "ready by" date.
5. **Box cost.** Box stock keeps its own weighted average. 10 boxes at 39.00, then Teddy's WAC rises to 19.00 and 7
   boxes come in at 40.00: box WAC = (390.00 + 280.00) ÷ 17 = **39.41**. A sale freezes 39.41 as its unit cost.

## 2. Breaking boxes back into parts

Owner only, k boxes from box stock (a slow seller after New Year, a recipe change). Boxes out at the box WAC;
stocked parts back to their own stock at their current WAC; service parts are used up; damaged parts are written
off. The gap is recorded as an assembly loss in the loss report: 39.41 − (19.00 + 12.00 + 8.00) = **0.41** per box.

## 3. Revenue split (reports, partial returns, partial refusals)

The price of **one box** is split over its parts in proportion to (list price × qty) at the sale, in qəpik, largest
remainder, ties to the earlier part; frozen with the sale. 6500 q × 3000/7500 = 2600 · × 2500/7500 = 2166.67 · 1300 ·
433.33 → floors 2600, 2166, 1300, 433 (6499), the last qəpik to the largest fraction → **26.00, 21.67, 13.00, 4.33**.

Several boxes repeat the one-box split (2 boxes = 52.00, 43.34, 26.00, 8.66), so a one-box return always matches;
splitting 130.00 at once would give 43.33 and 8.67. A part with qty > 1 refunds its share per unit rounded half up,
the last unit takes the rest ("Şam cütü" 2 × 17.00 + 3.00 at 30.00 → 27.57 → 13.79 then 13.78). All list prices 0 →
split by quantity. A box priced above its parts splits the same way; the product screen offers a packaging service
part for the difference.

The frozen unit cost (39.41) is split over the parts by their current costs (19, 12, 8, 1 of 40) the same way:
**18.72, 11.82, 7.88, 0.99**. A part returned alone goes back to its stock at that cost.

## 4. Discounts, coupons, above-standard price

- Coupons skip bundle lines; a minimum order counts the whole cart; a fixed coupon is capped at the other lines.
  Box 65.00 + 2 mugs 29.00, coupon 10%: 2.90 off the mugs only.
- Sellers never sell a box below its price; the owner's sale discount spreads over all lines after the box split.
- Above-standard selling applies to the box as one line: 70.00 typed → split 28.00, 23.33, 14.00, 4.67.

## 5. Returns and refusals

- Whole box back, unopened and complete, within 14 days: the price paid is refunded and the box goes back to box
  stock at its frozen sale cost.
- Opened or incomplete box, change of mind: refund the shares of the returnable parts brought back (Teddy only:
  26.00); those parts go to their own stock; service and personalised parts are not refunded.
- Faulty: full refund of what was paid (law); faulty parts written off, sound parts back to their own stock.
- Refusal at the door: a whole box goes back to box stock; refused single parts are removed at their share and go
  to their own stock; the partial-refusal fee rule (§4) applies.
- A box at 0 is out of stock like any item: online it shows "out of stock" with the back-in-stock note; at the
  counter it cannot be sold until a batch confirms more. There is no assembly at the till.

## 6. Changes to parts and boxes

- The box price may change at any time (future sales only). The parts list cannot change while the box has stock or
  an open batch: break the boxes or sell them out first, or create a new box product.
- Part price changes recompute "bought separately" and the saving badge only. A variant used in a box recipe cannot
  be deleted. A hidden part does not hide boxes already prepared; it blocks new batches.
- Limits: 2–20 part lines, qty 1–99, at least one stocked part, no box inside a box, no variants on a box.

## 7. Counter, receipts, stocktake, reports

- The till adds a box by barcode or search as one line from box stock, parts listed under it without prices.
- Packing slip lists the parts. Return receipt shows the parts returned with their shares.
- Stocktake counts prepared boxes as their own item and loose parts as parts. Parts reserved by an open batch are
  still loose stock; the count screen shows open batches so preparing pauses during a count.
- Reports: boxes have their own sales row; part rows show revenue "from boxes" separately; assembly losses and
  parts damaged while preparing show in the loss report.

## Concurrency

1. Planning a batch reserves all parts in one transaction with the same conditional update as orders (available ≥
   need, all parts or none); a failure returns the current maximum.
2. Confirming boxes locks the batch row; confirmed + lost ≤ planned; each confirm carries an idempotency key so a
   double tap does not count twice.
3. Selling, reserving and breaking boxes use the same atomic decrement on the box variant as single items.
4. Recipe edits are refused while box stock or an open batch exists, so a sale always freezes the recipe it was
   prepared with.

## Data changes

`products.kind` ('single' | 'bundle'), with one stocked variant per box; `bundle_lines` keyed by the bundle product;
`products.is_service`, `returnable`, `service_cost`; new `assembly_batches` (box, planned, confirmed, lost, ready by,
assignee, status open/closed/cancelled, who and when) and `assembly_batch_reservations`; stock movement reasons
`assembly_consume`, `assembly_produce`, `assembly_break`; new `sale_line_parts` (sale line → variant, qty, list
price, share, unit cost). `bundles.bundle_price` NULL is dropped; existing counter bundles migrate to box products.

## Riskiest calculations to test first

1. The split and its rounding, per box, with qty > 1 parts and the last-unit remainder; the cost split.
2. Batch reservation against concurrent orders and single sales on the same parts.
3. Box WAC across batches with changing part costs, and the assembly loss on breaking.
4. Returns: whole box back to box stock versus parts back to part stock.
5. Coupons on mixed carts (bundle lines excluded, minimum counts all).
