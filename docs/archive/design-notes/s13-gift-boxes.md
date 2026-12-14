# S13 gift boxes: design

Spec `docs/archive/tasks/s13-gift-boxes.md`. Model and numbers: `docs/design-notes/bundles.md`. Decided by Claude on the
owner's delegation (2026-12-13 20:55); the owner may veto. Migrations apply to an empty database and to one with rows:
every new column has a default, no row is rewritten, and old `bundles` rows are left as they are.

## Data
- `products.kind` text not null default `single`, check `single | bundle`. A box has exactly one variant (trigger
  refuses a second, ST130).
- `bundle_parts` (store_id, box_product_id, line_no, variant_id, quantity 1–99, returnable): the parts list. FK to the
  part variant `ON DELETE RESTRICT`, so a part cannot be deleted. Writes only through `save_gift_box` (owner); a
  trigger refuses any change while the box has stock or an open batch (ST131).
- Service part = a part whose variant does not track stock. Its cost is the variant's kept cost
  (`variant_costs.avg_cost`, else `cost_price`); it must have a cost row with a cost above 0 or the "pulsuz" tick.
- `assembly_batches` (box, number `QB-n`, planned, confirmed, lost, ready_by, assignee, status open/closed/cancelled,
  who/when). `assembly_confirms` (batch, k, unit_cost, idempotency key unique per batch). `assembly_losses` (batch,
  part, qty, reason) for damaged parts. `assembly_breaks` (box, k, box cost out, parts value in, loss).
- `sale_line_parts` (counter sale line or order item, part_no, variant, qty per box, list price, price share, cost
  weight, returnable), written by triggers when the line's cost row is written, so held sales get theirs at approval.
- Enum value `assembly_break` added to `stock_movement_reason`.

## Reservation of parts: reuse `reservations`
Availability is computed from active `reservations` in about twelve functions and views, and in the till lookup. A
new table would mean changing all of them. Instead a batch reserves through `reservations` rows with
`hold_type = 'assembly'` and `assembly_batch_id`; customer name and phone may be empty for that type only, and the
price is 0. `reservations_view` (holds list, aged holds) leaves them out, and a trigger refuses any change to an
assembly row unless the batch functions made it (`app.assembly_write`), so the holds routes cannot release or fulfil
one. Trade-off: one table holds two kinds of hold; the guard trigger and the view filter keep them apart.

## Cost
`trg_cost_stock_movement` gets one branch: an `assembly_produce` movement with reference type `assembly_confirm`
comes in at the confirm row's unit cost. Every other assembly movement uses the existing paths: parts out and boxes
out at their average, parts back in at their average.

## Selling
- A box sells as its variant, so stock, reservation, cost freezing (S3), holds and online orders work unchanged.
- `trg_apply_stock_movement`: a box variant never goes below 0, even with negative stock allowed (ST001).
- AFTER INSERT trigger on `counter_sale_lines`: a box line over the box's on hand (summed over the sale) is refused
  (ST136), so a short box is not parked for the owner; a seller's box line below its list price is refused (ST137).
- Price split: `split_box_price(price, weights[])` in SQL, the same largest-remainder rule as `allocate()` in
  `lib/counter-pricing`. Cost split for a partial return = the frozen line cost split by the kept cost weights, done
  by S11 at return time with the same function (no cost share stored, so a repriced held sale stays right).
- Coupons: `calculateDiscount` takes the subtotal for the minimum and the non-box subtotal for the discount.

## Old bundles
The old `bundles`/`bundle_lines` tables and `counter_sale_lines.bundle_id` stay for old sales. The till no longer
loads them and the old admin page is unreachable (route and menu entry removed; the file stays because tests render
it); the routes and the page file go in a cleanup issue (open item).

## API (owner unless marked)
`GET /admin/gift-boxes` (staff), `POST /admin/gift-boxes`, `GET /admin/gift-boxes/:id` (staff),
`PUT /admin/gift-boxes/:id` (name, price, SKU, barcode, parts), `POST /admin/gift-boxes/:id/batches` (plan; 409 with `max_boxes` and `short`),
`POST /admin/assembly-batches/:id/confirm` (staff), `POST /admin/assembly-batches/:id/damage` (staff),
`POST /admin/assembly-batches/:id/close`, `POST /admin/assembly-batches/:id/cancel`,
`POST /admin/gift-boxes/:id/break`. Till lookup items carry `box_parts` for a box.

## Error codes
ST130 bad box or parts list · ST131 parts list locked · ST132 parts short · ST133 more than planned or reserved ·
ST134 batch not open / has boxes · ST135 break more than free box stock · ST136 box over on hand at the till ·
ST137 seller below box price · ST138 assembly hold changed outside a batch function · ST139 role not allowed.

## Choices made while building
- A box's barcode is its variant's primary row in `variant_barcodes`, which the till lookup reads.
- The box name is stored the same in az, en and ru; the slug is `gift-box-<id>`. The box has no opening cost: its
  cost comes only from confirmed batches.
- A batch closes by itself when confirmed + lost reach planned. A damaged part is written off from the batch's hold
  and `lost` is recomputed from what the holds can still make.
- ST137 checks both the unit price and the line total after a cart discount; a hold pick-up sale skips it (the
  price was agreed when the hold was made).
- Assembly holds show in the till lookup's holds list with an empty customer name, so the seller sees why units
  are not free.
- Coupons skip box lines in the order quote, in staff order edits and in `/coupons/validate` (the cart sends its
  lines as `items`); the minimum order counts the whole cart.
- The till sale discount never touches a box line (`no_sale_discount` in `priceCounterSale`), for the owner too, so
  a box always sells at its price and the parts price split needs no discount share.
- A hold on a box (not an assembly or order hold) made by a non-owner below box price × quantity is refused (ST137).
- Confirm checks each tracked part is still on hand, so parts taken at the till while held cannot become boxes
  (ST133). A confirm replayed with the same key and a different count is refused (ST133).
- After a damage, the other parts' holds are trimmed to what the batch can still make.
