# Selling by weight, volume and length (kg, litre, metre)

Status: deferred — V2, after v1 (Ilkin, 2026-12-15). No code yet; the open decisions in §9 come first.

How a shop will stock and sell goods by kg, litre and metre (spec by Claude, 2026-12-15).

## 1. Problem and goal

A shop can only sell whole pieces today. Many small shops sell loose goods: tea, nuts, sweets and spices by the
kilo, oil by the litre, fabric and cable by the metre. Faking them as pieces ("100 g of nuts") breaks stock and margin.

Goal: a variant can be stocked and sold in **kg, l or m** with decimal quantities, through every flow that moves
stock (receipt, till, online order, hold, courier, return, stocktake, write-off, gift box), with cost, money and
reports exact to the qəpik. Pieces keep working exactly as now.

Out of scope: tonnes, square metres, litre-to-kg conversion, recipes, imperial units.

## 2. How established systems do it

| System | What it does | Lesson for Satio |
|---|---|---|
| Square | Unit type per item (g, lb, ft, custom), up to 5 decimals, decimal stock; scale with tare; label-scale barcodes [1][2] | Unit on the item; scale optional |
| Lightspeed X-Series | Price per unit; the scale's weight is typed as the quantity [3] | Typing the weight is enough to start |
| Shopify | Shows a unit price, but POS quantities are whole; shops price per gram, which 2-decimal prices make inaccurate [4][5] | Keep the base unit large |
| Odoo | Units in categories with one reference unit; ratios convert only within a category [6] | One base unit per variant |
| Cin7 Core | Stock in the base unit; a pack is its own SKU linked by a ratio [7] | A packed bag can draw from loose stock |
| GS1 | Prefixes 02, 20–29 are in-store codes carrying weight or price; GS1 Azerbaijan leaves the layout to each company [8][9] | Scale barcode layout set per shop |

## 3. Current state (read in code, main at b162be7)

The ledger was built ready for decimals; the selling side was not.

| Already decimal, `numeric(12,3)` | Whole numbers only (`integer` or a whole-number check) |
|---|---|
| `product_variants.on_hand`, `low_stock_threshold` | `counter_sale_lines.quantity`, `order_items.quantity`, `cart_items.quantity` |
| `stock_movements.quantity_delta`, `stock_movement_costs.running_quantity` | `customer_return_lines.quantity`, `bundle_parts.quantity`, `sale_line_parts.quantity` (1–99) |
| `reservations.quantity`, `goods_receipt_lines.quantity` | `assembly_batches.planned/confirmed/lost` |
| `stocktake_lines.counted_quantity`, `variant_barcodes.pack_quantity` | API: `counter-sales.ts` (`notWhole`), courier units (ST018), returns, `lib/counter-pricing` |

- `product_variants.unit_of_measure` exists (free text, default `pcs`); `trg_guard_variant_uom_immutable` refuses a
  change once the variant has movements.
- Costs: average cost is kept at 4 decimals (`running_avg_cost`, `counter_sale_line_costs.unit_cost`), but
  `goods_receipt_line_costs.unit_cost` and `stock_movement_costs.unit_cost` are 2 decimals.
- `priceCounterSale` multiplies qəpik by quantity, which only stays whole for whole quantities.
- 15 quantity fields in `lib/api-spec/openapi.yaml` are `integer`.
- v1 gap: receipt and stocktake screens accept decimals (`step="any"`) for piece items, against rules §3 ("whole
  units in v1"). Tracked as its own bug issue.

## 4. User stories

- **Owner**: I sell a product by kg, l or m with a price per unit, a minimum and a step (fabric from 0.5 m in 0.1 m
  steps). I receive 25 kg, write off what dried out, and see stock, cost, margin and loss in kg, as for pieces.
- **Seller (till)**: I pick the item, type the weight from the shop scale (or scan the scale's label) and the till
  shows `0,750 kq × 12,00 ₼/kq = 9,00 ₼`.
- **Customer (online)**: I see `12,00 ₼ / kq`, choose 0,5 kq with a stepper in the shop's steps, and I am told the
  final weight and price may differ slightly and will be confirmed.

## 5. Unit model

- **One stock unit per variant**: `pcs`, `kg`, `l` or `m`. Stock, price, cost, holds, counts and reports are all in
  that unit. `unit_of_measure` gets a check to these four values (more kinds later only by adding to the list).
- **Large base units on purpose**: kg not g, l not ml, m not cm. 3 decimals are exact to 1 g, 1 ml and 1 mm, and a
  price per kg fits 2-decimal money columns (per-gram prices are Shopify's problem [5]).
- **Display units** are views only (`750 q` for 0.750 kg). Labels: əd., kq, q, l, ml, m, sm; decimal comma,
  trailing zeros trimmed (0,75 kq).
- **Per variant settings** (proposed names): `min_sale_qty`, `qty_step` (both in the stock unit; defaults kg/l 0.1
  and 0.05, m 0.1 and 0.1, pcs 1 and 1). A till may type any quantity at or above 0.001; the step binds the
  storefront and is a hint at the till.
- **Pieces stay whole**: for `pcs` every quantity, in every table, must be a whole number. Today the API checks
  this; V2 moves the check into the database (one function used by every stock write), so no path can skip it.
- **Pack vs loose**: a pre-packed 500 g bag is its own variant in `pcs` with its own stock (simple, phase 1). A
  later option (phase 3) lets a packed variant draw `0.5` from the loose variant's stock, the way Cin7 links packs
  [7]. Receiving a 25 kg sack by its barcode already works through `variant_barcodes.pack_quantity` = 25.
- **Changing unit**: blocked after the first movement (existing trigger); the owner makes a new variant instead.

## 6. Money and rounding

- Line total = quantity × unit price, rounded half up to the qəpik, **once per line**; everything after that (sale
  discount, coupon, owner discount, refund splits) stays in whole qəpik as today (`allocate`).
- Unit price stays 2 decimals per stock unit; the till's discount limit works per unit × quantity as now.
- Cost: receipt line cost per unit moves to 4 decimals (`goods_receipt_line_costs.unit_cost`,
  `stock_movement_costs.unit_cost` to `numeric(12,4)`), so "3 kg for 10 AZN" is not rounded to 3,33. The owner may
  type the line total instead and the system divides. Movement value = quantity × cost, rounded to the qəpik.
- Partial return or courier "not returned" of a line: refund or debt = line total × part ÷ line quantity, and the
  last part takes whatever is left, so a whole line always comes to exactly its line total (rules §3 already do this
  for courier units).

## 7. Flows that change

| Flow | Change |
|---|---|
| Product form | Unit picker (4 values), price "per kq", min and step; same in the import file |
| Goods receipt | Decimal quantity for measured items, whole for pieces; cost per unit to 4 decimals or a line total |
| Till | Quantity field opens a numeric pad for measured items; "I counted, there are N" correction takes decimals; receipt prints `0,750 kq × 12,00` |
| Online store | Unit price shown on card, product page and cart; stepper in the variant's steps; "approximate weight" note for kg |
| Online order picking | For kg items staff enter the weighed quantity before courier assignment, within ±10 % of the ordered quantity (D3); the total is re-priced and the customer told |
| Courier units | "With the courier" and "not returned" take decimals for measured lines (ST018 and ST071 checks become unit-aware) |
| Returns | Decimal quantity up to what is left on the line; food sold loose is returnable only as faulty (D5) |
| Stocktake | Decimal counts, still blind |
| Write-off | Decimals; new reason "natural loss" (təbii itki) for drying, evaporation and cut remnants (D4) |
| Gift boxes | Parts may be measured items with decimal quantities (0.25 kg coffee per box) — phase 2 |
| Reports | Quantities always with their unit; never added across kinds |
| Running out / reorder | Forecast works in the stock unit; suggested quantity rounded up to the step |

## 8. Data model and API changes

1. `product_variants.unit_of_measure`: check `IN ('pcs','kg','l','m')`; migration maps today's values (`pcs`,
   `ədəd`, empty) to `pcs` and lists any other value for the owner before the check is added.
2. New columns on `product_variants`: `min_sale_qty numeric(12,3)`, `qty_step numeric(12,3)` (positive, defaults by
   unit). Scale code (phase 3): a per-store unique short code.
3. `integer` → `numeric(12,3)` on `counter_sale_lines.quantity`, `order_items.quantity`, `cart_items.quantity`,
   `customer_return_lines.quantity`, `bundle_parts.quantity`, `sale_line_parts.quantity`. A widening change: no value
   is lost. Views and functions that declare `quantity integer` in their result are re-created.
4. One SQL function checks a quantity against its variant (pcs ⇒ whole; > 0 or ≥ 0 by flow; at most 3 decimals) and
   every stock write calls it.
5. Cost columns to 4 decimals as in §6.
6. OpenAPI: the 15 `integer` quantity fields become `number` with `multipleOf: 0.001`; variant responses carry
   `unit_of_measure`, `min_sale_qty`, `qty_step`; codegen as usual. `lib/counter-pricing` and `lib/order-pricing`
   round each line once and keep the rest in qəpik.
7. UI: `quantity-stepper.tsx` gets a decimal mode; one formatting helper for quantity + unit in Azerbaijani.

## 9. Open decisions for Ilkin (my recommendation first)

| # | Question | Recommendation |
|---|---|---|
| D1 | Which units? | kg, l, m only; add more by request |
| D2 | Smallest quantity | 3 decimals (1 g, 1 ml, 1 mm) |
| D3 | Online orders by weight | Allowed; staff weigh at picking, ±10 % allowed, total re-priced before courier; a prepaid difference is refunded or collected at the door |
| D4 | New write-off reason "natural loss" | Yes, so drying and remnants are not mixed with "lost" in the loss report |
| D5 | Returns of loose food | Only as faulty; fabric and cable cut to length not returnable for change of mind (to check with a lawyer) |
| D6 | Pre-packed bags | Separate piece variants now; linking to loose stock in phase 3 |
| D7 | Scales | Phase 1 typed by hand; phase 3 label-scale barcodes (prefix 20–29, layout set per shop); a scale wired to the browser only if a shop asks |
| D8 | Unit price display | Always shown for measured goods; check with the accountant or a lawyer whether it is required in Azerbaijan |

## 10. Phases

1. **Counter**: unit model, decimal columns, database checks, receipt, till, stocktake, write-off, returns, reports;
   online sells these items in fixed steps only.
2. **Online and the rest**: weighing at picking (D3), courier decimals, gift box parts, import columns.
3. **Hardware and packs**: label-scale barcodes, packed variant drawing from loose stock.

## 11. Edge cases

- 0.333 kg × 10,00 = 3,33 per line; the sale total adds line totals, never re-rounded.
- A return of 0.2 of a 0.5 kg line twice: the second part takes the remainder, so the two refunds equal the line.
- Stock 0.004 kg left after selling a whole cheese: shown in "running out"; written off as natural loss.
- Piece item given 1.5 anywhere (API, import, SQL): refused by the database check.

## 12. Acceptance criteria

- A kg item receives 25.000 kg at 3,20/kg; on hand 25.000; average cost 3.2000.
- The till sells 0.750 kg at 12,00/kg: line 9,00 ₼, on hand 24.250, cost of the line 2,40 ₼, margin 6,60 ₼.
- A sale of 1.5 for a piece item is refused by the API and by the database.
- The storefront offers 0,1 / 0,2 / 0,3 kq for a variant with minimum and step 0.1, and refuses 0,15 kq.
- Stocktake counts 24.180; the stocktake correction is −0.070 kg at the average cost.
- Loss report shows kg write-offs in kg and their value; no report adds kg to pieces.

## Sources

- [1] Square, item unit type and decimal quantities: https://squareup.com/help/us/en/article/6678-item-unit-type-and-decimal-quantities-faqs
- [2] Square, sell items by weight: https://squareup.com/help/us/en/article/6694-sell-items-by-weight
- [3] Lightspeed X-Series, weighted products: https://x-series-support.lightspeedhq.com/hc/articles/229801028
- [4] Shopify, unit prices: https://help.shopify.com/en/manual/products/details/product-pricing/unit-pricing
- [5] Shopify Community, selling by weight on POS: https://community.shopify.com/t/frustration-with-trying-to-sell-items-by-weight/675092
- [6] Odoo 19, units of measure: https://www.odoo.com/documentation/19.0/applications/inventory_and_mrp/inventory/product_management/configure/uom.html
- [7] Cin7 Core, additional units of measure: https://help.core.cin7.com/hc/en-us/articles/9034463961231-Additional-Units-of-Measure
- [8] GS1, summary of prefixes 20–29 (Azerbaijan entry): https://www.gs1.org/docs/barcodes/SummaryOfGS1MOPrefixes20-29.pdf
- [9] GS1 UK, variable measure barcodes: https://gs1uk.org/knowledge-hub/barcodes/how-to-barcode-variable-measure-items
