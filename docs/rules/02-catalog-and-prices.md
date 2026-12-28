# §2. Catalog and prices

Status letters and sources: `docs/business-rules.md`.

- D Stock lives only on variants. A simple product has one variant [inventory-domain].
- D Gift wrapping, messages and engraving are services: a variant with `track_stock = false`. Each store decides per
  service whether it costs money [decisions 2026-11-28].
- D Selling below cost is allowed. There is no minimum price [owner, 2026-12-09].
- D A cost price is required when a product or variant is created (0 or more, two decimals, entered by the owner;
  for a service it is its fixed cost, 0 allowed). It is the opening average cost until the first goods receipt. There
  is no "no cost" state, so no screen or report warns about a missing cost [Ilkin 2026-12-13].
- D Opening cost (the purchase cost of goods already on the shelf when the shop starts, entered at import or at the
  first stock-in) is required and entered by the owner. There is no estimate and no default: an import row without
  a cost is refused. Cost 0 is allowed only with an explicit "pulsuz" (free) tick on that product, for goods that
  really cost nothing, such as a supplier's gift or a sample [Ilkin 2026-12-13, stock audit Q7 and its follow-up].
  A copied product opens at the owner's own cost of the item it was copied from, free tick kept; where that item
  has no cost, or 0 without the tick, the copy has no cost until the owner enters it [delegated 2026-12-13, #315].
  The opening count follows the same rule (§3).
- D A hidden product is off the storefront but can still be sold at the counter [Ilkin 2026-12-13, stock audit Q11].
- D A product is active, hidden or archived (`products.status`, #658). Hidden: also in phone orders, not in online
  ones. Archived: sold nowhere, history kept, restorable; refused while it is a part of a gift box on sale, or a box
  with an open batch. Archiving with stock is allowed after a confirm [Ilkin 2026-12-23 "Aç"; defaults on #658].
- D Price and cost may change at any time and change only what comes after. Each sale and order keeps, as made, its
  list price, charged price, discount split, unit cost and the totals computed from them. Receipts, reports, margin,
  refunds and the cash count read those kept figures, never today's price or cost, and no later edit rewrites a
  past sale [Ilkin 2026-12-13].
- D "Old price" above the price shows a discount badge; the discount percent is computed, never typed [design].
- D Installment text ("X AZN per month") is hidden by default. It may be shown only when the store has a real
  installment partner [owner agreed 2026-12-09].
- B Every product belongs to exactly one category, main or sub [owner 2026-12-10]. Two levels only. The database
  allows one link per product, the API and the product form take one, and the form requires it on save; the
  import takes `Main > Sub`, uses the first of several with a warning and needs a category for a new product
  (S12b). Products that had none keep none until the owner assigns one.
- D Category rules (status, manual order, delete moves products, main page shows subcategory products, link
  redirects): `docs/archive/design-notes/categories-and-delivery-methods.md` §2 [design 2026-12-10, boards 38, M17,
  delegated 2026-12-13]. B in the database and API (S12a); screens:
  `docs/archive/audits/s12-open-items.md`.
- B At the counter an owner or seller may change a non-bundle line's unit price (0 or more, two decimals). The line keeps
  `list_unit_price` and `charged_unit_price` and the sale keeps the cashier; `price_mismatch` flags the difference to
  the owner only; revenue and margin use the charged price. Bundles: see §11. Online orders are always priced by
  the server [#277].
- D A seller's price changes count toward the one discount limit in §5 (#276) [delegated 2026-12-13].
- D Each product has a standard (list) price. At the counter the seller enters the price actually charged, which may
  be above the standard price; in small shops prices are often not on the product and selling above standard is
  normal practice the owner accepts. Owner setting per store: "sellers may sell above the standard price" (on by
  default) and an optional maximum percent (empty means no maximum). No reason and no approval are needed for a raise.
  A cut below standard stays under the discount limit; raises are never netted against cuts. The actual price is
  always recorded, so revenue, margin and the cash count use it, and the receipt shows it. The owner's reports show the
  above-standard difference per seller per day. Online orders never go above the price at order time; where a price is
  shown on a shelf, that price applies (assumed consumer-law point, to check with the accountant or a lawyer)
  [Ilkin 2026-12-13, delegated 2026-12-13].

## Variants

- B A product has options (for example size or colour) with values. A variant is one combination of values.
- B Every product has one default variant. Its price is the product price.
- B A combination of values must be unique among the product's variants. Archived variants count too.
- B A product can have up to 20 images. An image can be set to one variant [#754].
