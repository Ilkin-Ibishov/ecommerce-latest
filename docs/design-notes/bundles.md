# Bundles (gift boxes): model, rules and worked numbers

Status: decided by Claude on the owner's delegation, 2026-12-13; the owner may veto any point. Rules live in
`docs/business-rules.md` §11; this note holds the reasoning and the worked numbers.

## What exists today and what the design wants

| | Code today (M3a "minimal bundle") | Canvas design (boards 45, 46, product page) |
|---|---|---|
| Where it sells | Counter only | Online and counter |
| What it is | A row in `bundles` + `bundle_lines`; the till tags component lines with `bundle_id` | A product of kind "bundle" with photos, category, price, SKU, barcode |
| Price | `bundle_price`, may be NULL ("shortcut, no discount") | Fixed price, required |
| How the price reaches lines | Discount = complete sets × (Σ parts − bundle price), split by largest remainder over gross | Split over parts by their prices, for reports and returns |
| Stock | Parts only | Parts only; "can be assembled" = scarcest part |
| Services in a box | None | Service parts (packaging, card) with no stock |

The design wins: a bundle becomes a product kind. `lib/counter-pricing` `allocate()` (largest remainder in qəpik)
is kept as the one split function. Pre-assembled boxes stay counted as parts (roadmap §16.6); real assembly stock
(`assembly_consume` / `assembly_produce`) waits for its trigger in `docs/tasks/warehouse-roadmap.md`.

## Running example: "Ad günü qutusu", price 65.00

| Part | Qty | List price | Cost (WAC) | Stock kind |
|---|---|---|---|---|
| Teddy ayı | 1 | 30.00 | 18.00 | stocked |
| Ətir · Vanil | 1 | 25.00 | 12.00 | stocked |
| Gül buketi | 1 | 15.00 | 8.00 | made to order, not returnable |
| Açıqca | 1 | 5.00 | 1.00 | service, personalised |
| **Sum** | | **75.00** | **39.00** | |

"Bought separately" shows 75.00, saving 10.00 (−13%). Margin 65.00 − 39.00 = 26.00 (40%).

## 1. Revenue split (the most sensitive calculation)

Rule: the price of **one box** is split over its parts in proportion to (list price × qty), in qəpik, largest
remainder, ties to the earlier part. List prices are taken at the moment of sale and frozen with the sale.

6500 q × 3000/7500 = 2600 · 6500 × 2500/7500 = 2166.67 · 1300 · 433.33 → floors 2600, 2166, 1300, 433 (6499),
1 qəpik left goes to the largest fraction (.67) → **26.00, 21.67, 13.00, 4.33 = 65.00**.

Several boxes: the split is per box, then × boxes, so every box carries the same split. Splitting 130.00 at once
would give 52.00, 43.33, 26.00, 8.67, which is not 2 × (26.00, 21.67, 13.00, 4.33) = 52.00, 43.34, 26.00, 8.66,
and a one-box return would then not match. Per box avoids that.

Part with qty > 1: "Şam cütü" = 2 × candle 17.00 + matches 3.00 = 37.00, sold at 30.00 → shares 27.57 (candles, both
units together) and 2.43. Per unit: the first unit back gets 27.57 × 1/2 rounded half up = 13.79, the last unit gets
what is left, 13.78. Refunds of one line never exceed its share.

Edge cases: all parts at list price 0 → split by quantity. A box priced above the sum of its parts (e.g. 80.00 vs
75.00) splits the same way; parts then carry more than their list price (32.00, 26.67, 16.00, 5.33). The product
screen offers to add the 5.00 as a "Qablaşdırma" service part so reports read plainly; the owner may decline.

## 2. Cost and margin

Box cost at sale = Σ (part WAC × qty) at that moment, frozen on the sale's stock movements (as for single items).
Service parts carry a fixed cost the owner enters when creating them (box, ribbon); required, 0 allowed; no stock.
Every part therefore has a cost, so the box cost is never partial.
Per-part margin = share − part cost: 8.00, 9.67, 5.00, 3.33 = 26.00. The product screen warns when the price is
below the box cost; saving is still allowed for the owner. Later cost changes move the screen's margin, never past sales.

## 3. Availability

Available boxes = min over stocked parts of ⌊available part ÷ qty in box⌋; made-to-order and service parts do not
limit. Example: Teddy 6 on hand, 1 reserved → 5; Ətir 3 → **3 boxes**. A second box that holds 2 × Ətir shows ⌊3/2⌋
= 1. Both draw from the same Ətir, first come first served; the existing atomic multi-item decrement takes all parts
of an order or none. Online uses available (reservations count); the counter uses on hand, like single items.
At 0 the box shows "can't be assembled now" and offers the back-in-stock WhatsApp note.

## 4. Discounts, coupons, above-standard price

- Coupons skip bundle lines. A cart of the box (65.00) + 2 mugs (29.00), coupon 10%: discount 2.90 on the mugs only;
  a "minimum order 50" counts the whole cart (94.00). A fixed coupon is capped at the non-bundle lines.
- Sellers cannot sell a box below its price. The owner's sale discount spreads over all lines, parts of boxes
  included, after the box split (existing two-stage order).
- Above-standard selling (§2) applies to the box as one line: the seller types 70.00 for the box; the split uses
  70.00 → 28.00, 23.33, 14.00, 4.67. Part prices inside a box are never typed one by one.

## 5. Returns and refusals

- Faulty goods: full refund of what was paid (law), whatever the parts.
- Change of mind within 14 days: refund the shares of returnable parts only. Whole box back: 26.00 + 21.67 =
  **47.67**; flowers (13.00) and the personalised card (4.33) stay with the customer. One part back (the teddy):
  26.00. No clawback of the box saving: the share already carries it.
- Returned parts go back to their own stock (damaged → write-off at current cost).
- Refusal at the door: the courier can refuse a whole box or single parts; the amount removed is the share, and the
  partial-refusal fee rule (§4) applies.
- A part missing at phone confirmation: swap it for another variant at the same box price (customer's yes; split
  recomputed with the new part's list price), remove it and lower the price by its share, or remove the box.

## 6. Changes to parts and boxes

- Part price changes: the box price stays; "bought separately" and the saving badge recompute. If the box becomes
  dearer than its parts, the badge disappears and the owner sees a warning on the product list.
- Part hidden, archived or out of the catalog: the box hides itself and the owner sees it on the Today screen.
  A variant in an active box cannot be deleted until it is taken out of the box.
- Editing a box's parts or price changes future sales only; placed orders keep their frozen parts and split.
- Limits: 2–20 part lines, qty 1–99, at least one stocked part, no box inside a box, no variants on a box.

## 7. Counter, receipts, stocktake

- The till adds a box by its barcode or by search, as one line with its parts listed under it. Scanning loose parts
  does not turn them into a box (the M3a tagging goes away).
- Receipt: one line per box with its price; parts printed under it without prices. Packing slip: parts with qty and
  shelf place. Return receipt: the parts returned with their shares.
- Stocktake: parts inside boxes already assembled are part stock. The count screen has "assembled boxes on the
  shelf" per bundle, which adds N × parts to the counted quantities, so assembled boxes do not show as missing parts.
- Reports: boxes have their own sales row (count, revenue, margin); part rows show revenue "from boxes" separately.

## Data changes

`products.kind` ('single' | 'bundle'); `bundle_lines` keyed by the bundle product; `products.is_service`,
`products.returnable`, `products.service_cost`; new `sale_line_parts` (order item or counter line → variant, qty,
list price at sale, share, unit cost at sale). `bundles.bundle_price` NULL ("shortcut") is dropped; existing counter
bundles migrate to bundle products.

## Riskiest calculations to test first

1. The split and its rounding, per box, with qty > 1 parts and the last-unit remainder.
2. Availability with parts shared by several boxes and single sales, under concurrent orders.
3. Change-of-mind refunds that exclude non-returnable parts, and partial refusal at the door.
4. Coupons on mixed carts (bundle lines excluded, minimum counts all).
5. Frozen cost and list prices after later price or cost edits.
