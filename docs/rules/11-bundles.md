# §11. Bundles (gift boxes)

Status letters and sources: `docs/business-rules.md`.

Worked numbers and reasoning: `docs/archive/design-notes/bundles.md`. The model (shop-designed boxes prepared ahead, with
their own stock and their own preparing process) is Ilkin's, 2026-12-13; details are [delegated 2026-12-13].
- D A bundle is a product of kind "bundle" (photos, category, price, SKU, barcode), sold online and at the counter.
  It has 2–20 part lines (variant, qty 1–99), at least one stocked part, no bundle inside a bundle, no variants.
  Parts may be services (packaging, card) with no stock and a fixed cost (required, 0 allowed). The counter-only "minimal
  bundle" with a NULL price is retired.
- D The shop designs each box and prepares boxes ahead; the customer never builds one and there is no assembly at
  the till. Prepared boxes are stock of their own, sold, reserved and counted like a single item; a box at 0 is out
  of stock and cannot be sold at the till until a batch prepares more [Ilkin 2026-12-13].
- D Preparing is a batch: only the owner plans N boxes and the stocked parts are reserved (all or none; the screen shows
  the most boxes possible). Owner or seller confirms boxes as they are finished, in several steps if needed; each
  confirm moves parts out and boxes in, at box cost = Σ part cost × qty + service costs. Parts damaged while
  preparing are written off from the reservation. Only the owner closes a batch (unused parts are released) or
  cancels one with no box confirmed; nothing closes by itself. Box stock keeps its own weighted average cost
  [owner-only planning confirmed by Ilkin 2026-12-13].
- D Only the owner breaks boxes back into parts: stocked parts return at their current cost, services are used up,
  the gap is an assembly loss. The parts list cannot change while the box has stock or an open batch [Ilkin
  2026-12-13].
- D The box price is fixed and required. For reports and refunds the price of one box is split over its parts by
  list price × qty at the moment of sale, in qəpik, largest remainder, ties to the earlier part; several boxes
  repeat the one-box split. The split, list prices and costs are frozen with the sale.
- D A sale freezes the box's average cost, split over its parts by their current costs for partial returns. The
  product screen warns when the price is below cost or above the
  parts' sum (it offers a packaging service part for the difference).
- D Coupons skip bundle lines; a minimum order counts the whole cart; a fixed coupon is capped at the other lines.
  Sellers never sell a box below its price (the till says so first; the database refuses it, ST137); the owner, or a
  role with `discounts.override`, may lower a box line's price at the till [S13 AC 12, #781]. The till's sale
  discount, the owner's too, skips box lines and spreads over the other lines (§5; S13 decision 2026-12-14, #808).
  Above-standard selling applies to the box as one line, and the split uses the price actually charged.
- D A whole box back unopened and complete within 14 days: the price paid is refunded and the box goes back to box
  stock. Opened or incomplete, change of mind: refund the shares of the returnable parts brought back (services and
  personalised parts are not refunded); they go to their own stock. Faulty: full refund. A part line with qty > 1
  refunds its share per unit rounded half up; the last unit takes what is left.
- D A return uses the parts the box was sold with, not today's parts list. A box returned after its parts list
  changed does not go back to box stock: its parts go to their own stock. Perishable parts (flowers, food) are
  written off on any opened or broken-up return, never put back [delegated 2026-12-13, stock audit follow-up].
- D At the door the courier can refuse a whole box (back to box stock) or single parts (removed at their share,
  back to their own stock).
- D A hidden part blocks new batches but not boxes already prepared; a variant in a box recipe cannot be deleted.
  Box price edits change future sales only. Part price changes recompute "bought separately" and the saving badge.
- D The till adds a box by barcode or search as one line, parts listed under it; loose parts are not turned into a
  box. Receipts print the box with its price and the parts without prices. Stocktake counts finished boxes as their own item;
  parts of an open batch not yet made into boxes are counted as loose parts [delegated 2026-12-13, stock audit follow-up].
  Reports show boxes as their own row; assembly losses show in the loss report.
