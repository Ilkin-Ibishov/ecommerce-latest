# Business rules (the bible)

One file for every business rule of the product. Code and designs follow this file, not the other way round.
**A new rule is added here in the same PR that builds it.** A rule that exists only in chat or in a design is not a rule.
Owner decisions with dates: `docs/decisions.md`. Stock invariants in depth: skill `inventory-domain`.

Status of each rule: **D** decided by the owner · **B** built and verified in code · **P** proposed, needs the owner's
yes · **O** open question. Source in brackets.

## 1. Stores and accounts
- D One database, `store_id` on every row; one account and phone per store [decisions 2026-11-30].
- D Staff sign in by phone with a one-time code (WhatsApp or Telegram). No passwords [per-store auth].
- B Customers may order as guests. Sign-in is optional.
- D A deleted store is soft-deleted for 30 days, then purged [decisions, store-deletion].
- P Roles: owner (everything), seller (counter and orders, no cancel or discount beyond a limit), courier (own
  deliveries only). Today only `admin`, `staff`, `customer` exist in code. Owner confirmed on 2026-12-09 that courier
  role, permission matrix and owner approval are wanted; the exact permission list gets its own design note.
- P Only the owner can cancel an order, change the plan, add or remove admins, and give a discount above a seller's limit.
- P A courier sees only orders assigned to them; the customer's phone is hidden 24 hours after delivery.

## 2. Catalog and prices
- D Stock lives only on variants. A simple product has one variant [inventory-domain].
- D Gift wrapping, messages and engraving are services: a variant with `track_stock = false`. Each store decides per
  service whether it costs money [decisions 2026-11-28].
- D Selling below cost is allowed. There is no minimum price [owner, 2026-12-09].
- D "Old price" above the price shows a discount badge; the discount percent is computed, never typed [design].
- D Installment text ("X AZN per month") is hidden by default. It may be shown only when the store has a real
  installment partner [owner agreed 2026-12-09].
- D Every product belongs to exactly one category, main or sub [owner 2026-12-10]. Two levels only (B in the API).
- P Category rules (status, manual order, delete moves products, main page shows subcategory products, link
  redirects): `docs/design-notes/categories-and-delivery-methods.md` §2 [design 2026-12-10, boards 38, M17].
- P A seller may change a line's unit price at sale time (#276, not built): owner or within a limit, and every override
  is recorded with the user.

## 3. Stock
- D Every quantity change writes one immutable movement with a reason and the user. No other way [inventory-domain].
- D On-hand never goes negative. Reservations lower *available*, not *on hand*, and live in their own table.
- B Online orders check available stock. The counter bypasses the reservation check (the item is in the customer's
  hand) but not the on-hand floor.
- O A counter sale at 0 on hand. The design says "the sale goes through". That breaks the on-hand floor. Proposed
  alternative: block the sale and offer a one-tap "I counted, there are N" correction (a `stocktake_correction`).
- B Stocktake counts are blind (the system quantity is not shown while counting).
- P Two counters may count the same item; differences must be resolved before the stocktake is confirmed.
- D A cancelled or refused-at-delivery order returns its stock [`RESTOCK_STATUSES`].
- D Goods receipts add stock at the entered cost; extra costs (transport) are spread over lines by value. A confirmed
  receipt is never edited, only cancelled and re-entered.

## 4. Orders
- D Statuses: pending → phone_verified → courier_assigned → shipped → delivered, with cancelled and
  refused_at_delivery as exits. Allowed transitions are in `order-status.ts` and `set_order_status`.
- D The shop confirms every online order by phone before dispatch.
- D Delivery works exactly as in dukanim.az: the store lists delivery methods (price, free-over amount, days, cities
  reached, pickup flag); the customer picks a city from a fixed list of 73 and sees only methods reaching it; the fee
  is computed, copied onto the order and never typed by hand [owner 2026-12-10, #259, not built]. Details:
  `docs/design-notes/categories-and-delivery-methods.md` §1, board 39.
- D The free-delivery threshold is set per delivery method, not per store [owner 2026-12-10].
- D Payment is on delivery (cash or card to the courier). Online card payment is a later per-store option (#258).
- P Unreachable customer: the order stays in the daily list with a reminder; the owner cancels manually. No
  automatic cancel in v1 (it would need a scheduler) [owner agreed 2026-12-09].
- P Gift orders: recipient, card text and "hide prices on the packing slip" exist only when the Gift module is on.
  The "remind me next year" feature is cut from v1 [owner agreed 2026-12-09].

## 5. Counter (point of sale)
- D A plain non-fiscal receipt is enough; no VÖEN or address fields [decisions 2026-11-13, 2026-11-28].
- D No gift certificates or store credit [decisions 2026-11-18].
- B The owner can apply `owner_discount` on a sale.
- P A seller's discount limit (percent). Above it, the owner approves. v1: owner enters a code; phone approval
  requests come later.

## 6. Money
- P Daily cash close (#280): expected cash = morning box + cash sales + cash received from couriers − cash refunds −
  expenses paid from the box. The seller counts; a difference needs a reason and is recorded.
- P A closed day is not edited; mistakes are corrected by a dated adjustment.
- P Cash a courier collects is the courier's liability until the owner marks it received. If the courier hands over
  less, the difference stays as a debt on the courier.
- P Expenses (#279): rent, utilities and similar; reports show net profit = gross profit − expenses.
- B Profit is computed from the weighted average purchase cost. Products without a cost are excluded and the report
  says so.
- D Card money arrives 1–3 business days after the sale; reports show it separately.

## 7. Plans and trial
- D Plans 19 / 49 / 99 AZN per month [PR 165]. Trial and billing are not built yet (#260, #232).
- D When the 14-day trial ends without a chosen plan, the store pauses (the storefront stops taking orders) and the
  admin asks the owner to choose a plan to continue [owner 2026-12-10].
- D Yearly billing stays: a year costs 10 months' price [owner 2026-12-10].
- D No multi-location (branches, separate warehouses) in v1 [owner 2026-12-09].

## 8. Language and copy
- D Storefront in AZ, RU, EN; every new string in all three dictionaries (test enforces it).
- P Admin uses plain words from the glossary in the admin audit; no accounting terms the owner would not use.
- O Admin languages (AZ+RU proposed).

## 9. Design
- D Base theme "D": one font family (Geologica), the owner picks one accent colour, the accent fills but is never text
  colour, text and prices are ink, radius 6/10/16, no card shadows [design 2026-12-09].
- D Gift is a module, off by default. The base storefront has nothing gift-related [design 2026-12-09].
- D Per-store-type theme packs (gift, campaign, premium) are parked.
