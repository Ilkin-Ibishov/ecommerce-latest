# Business rules (the bible)

One file for every business rule of the product. Code and designs follow this file, not the other way round.
**A new rule is added here in the same PR that builds it.** A rule that exists only in chat or in a design is not a rule.
Owner decisions with dates: `docs/decisions.md`. Stock invariants in depth: skill `inventory-domain`.

Status of each rule: **D** decided by the owner · **B** built and verified in code · **P** proposed, needs the owner's
yes · **O** open question. Source in brackets. `[delegated 2026-12-10]`: the owner asked Claude to settle standard
business-logic choices without asking; these count as D.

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
- D v1 features need no scheduled jobs: everything is computed when a page or request runs. Reminders, digests and
  automatic cancels wait for a later release [owner 2026-12-09, delegated 2026-12-10].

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
- B At the counter an owner or seller may change a non-bundle line's unit price (0 or more, two decimals). The line keeps
  `list_unit_price` and `charged_unit_price` and the sale keeps the cashier; `price_mismatch` flags the difference to
  the owner only; revenue and margin use the charged price. Bundles keep their price. Online orders are always priced by
  the server [#277].
- P A per-seller limit on price changes with owner approval comes with the roles work (#276).
- D A new product is added on a full page (board 45), not a drawer [owner 2026-12-10]. Fields: photos (up to 10, the
  one marked main shows on cards, resized to 1200×1200), name per language (AZ required, RU/EN fall back to AZ), short
  description (300 chars), description (bold, italic, lists, links), specs as name/value rows, price, old price,
  purchase cost, category, brand, visible/featured/deal of the day, link and SEO title/description (fallback to name
  and short description). Field rules: `docs/design-notes/product-create-page.md` [delegated 2026-12-10].
- D "Save hidden" needs only the AZ name. "Create and publish" also needs price > 0, a category, an old price above the
  price (if given) and at least one value per option [delegated 2026-12-10].
- D Variants: up to 3 options and 100 variants; colour uses a fixed palette of 21 named colours; each variant has its
  own price, SKU, barcode, opening quantity and low-stock level. Opening quantity is written as an opening stock
  movement at the entered purchase cost, under the user's name [delegated 2026-12-10].
- D A bundle (a box of several products, e.g. a birthday box) is a product of its own: photos, names, category, link,
  storefront page, created on the same page with a type switch. It has no stock of its own: "can be made" is the
  smallest of each part's available ÷ quantity; parts that do not track stock never limit it. 2–20 parts, whole
  quantities, no box inside a box, one variant per part (no customer choice in v1) [delegated 2026-12-10, owner asked
  for the feature; details `docs/design-notes/product-bundles.md`].
- D A bundle's price is set by the owner. Below the sum of the parts: the saving is shown. Above it: the difference is
  added as a "Packing" service part, so the parts always add up to the box price (keeps `bundle_discount` ≥ 0). The
  box price is split over the parts by list price for reports and returns [delegated 2026-12-10].
- D Not in v1: quantity-tier discounts, panel-only tags, an add-on checkbox on every product page, selling when stock
  is 0 (a product made to order turns stock tracking off instead) [delegated 2026-12-10].

## 3. Stock
- D Every quantity change writes one immutable movement with a reason and the user. No other way [inventory-domain].
- D On-hand never goes negative. Reservations lower *available*, not *on hand*, and live in their own table.
- B Online orders check available stock. The counter bypasses the reservation check (the item is in the customer's
  hand) but not the on-hand floor.
- D A counter sale at 0 on hand is blocked; the counter offers a one-tap "I counted, there are N" correction (a
  `stocktake_correction`) and then sells [delegated 2026-12-10].
- B Stocktake counts are blind (the system quantity is not shown while counting).
- P Two counters may count the same item; differences must be resolved before the stocktake is confirmed.
- D A cancelled or refused-at-delivery order returns its stock [`RESTOCK_STATUSES`].
- D Selling a bundle, online or at the counter, posts one movement per part, tagged with the bundle; online orders
  reserve the parts. A deleted part hides the bundle until replaced [delegated 2026-12-10].
- D Goods receipts add stock at the entered cost; extra costs (transport) are spread over lines by value. A confirmed
  receipt is never edited, only cancelled and re-entered.
- D A supplier is optional on a goods receipt; the supplier module is gone from the design [delegated 2026-12-10].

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
- D Pickup and post methods reuse the existing statuses (no new statuses): `courier_assigned` reads "ready" or
  "handed to post" by method, `delivered` reads "handed over" or "arrived" [delegated 2026-12-10].
- D The owner's WhatsApp gets: new order, refusal at delivery, an item reaching its low-stock level, a cash close with
  a difference, a staff approval request (always on). Each is a switch in Settings; no daily digests
  [delegated 2026-12-10, board 30].

## 5. Counter (point of sale)
- D A plain non-fiscal receipt is enough; no VÖEN or address fields [decisions 2026-11-13, 2026-11-28].
- D No gift certificates or store credit [decisions 2026-11-18].
- B The owner can apply `owner_discount` on a sale.
- P A seller's discount limit (percent). Above it, the owner approves on the phone (owner 2026-12-09, board M15).
- D No sale on credit (nisyə) in v1 [delegated 2026-12-10].
- D Returns within 14 days, found by receipt or order number. Per line: quantity and reason. Damaged goods do not go
  back to stock (written off at cost). Refund in cash from the box or on the card terminal; for an online order, in
  cash at the shop or through the courier. The delivery fee is refunded only when the whole order comes back. A
  seller's return needs the owner's approval. A return is never edited [delegated 2026-12-10, board 42].

## 6. Money
- D Cash close is a blind count by denomination (200 AZN down to 1 qəpik): the person counting sees the expected
  amount only after entering the count. On a difference the screen asks for a recount, then a reason. A seller's
  difference over 5 AZN needs the owner's approval. The closer picks how much stays in the box for tomorrow; the rest
  is recorded as taken out, with who took it. A closed day is not edited [delegated 2026-12-10, research: Shopify,
  Lightspeed and KORONA cash-handling guides; board 32, M13].
- D Expected cash = opening amount (counted when the box opens) + cash sales + cash from couriers − cash refunds −
  expenses and take-outs recorded during the day. Every non-sale cash movement needs a reason and a name.
- D Courier settlement counts only delivered cash orders. Card payments on the courier's terminal are not cash. The
  owner ticks the orders whose cash was handed over and enters the amount; a shortfall stays as the courier's debt,
  an excess is not accepted. The courier can get a WhatsApp receipt [delegated 2026-12-10].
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
- D Billing is manual in v1: the owner picks a plan, gets an invoice with the bank details and pays by transfer, then
  presses "I paid". The store stays open up to 3 days while the platform owner checks the transfer in the platform
  admin and confirms it [delegated 2026-12-10, boards 40, 44].
- D Limits count visible products and staff seats. Hidden products do not count. At the limit a dialog offers the
  next plan or hiding products [delegated 2026-12-10, board 41].
- D A paused store shows a "temporarily closed" page with status 503; order tracking and policy pages stay open; the
  admin stays usable but takes no new orders. Trial end and pause are checked when a request runs, not by a
  scheduler [delegated 2026-12-10, board 41].

## 8. Language and copy
- D Storefront in AZ, RU, EN; every new string in all three dictionaries (test enforces it).
- P Admin uses plain words from the glossary in the admin audit; no accounting terms the owner would not use.
- O Admin languages (AZ+RU proposed).

## 9. Design
- D Base theme "D": one font family (Geologica), the owner picks one accent colour, the accent fills but is never text
  colour, text and prices are ink, radius 6/10/16, no card shadows [design 2026-12-09].
- D Gift is a module, off by default. The base storefront has nothing gift-related [design 2026-12-09].
- D Per-store-type theme packs (gift, campaign, premium) are parked.
