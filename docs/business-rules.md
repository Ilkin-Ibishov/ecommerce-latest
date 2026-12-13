# Business rules (the bible)

One file for every business rule of the product. Code and designs follow this file, not the other way round.
**A new rule is added here in the same PR that builds it.** A rule that exists only in chat or in a design is not a rule.
Owner decisions with dates: `docs/decisions.md`. Stock invariants in depth: skill `inventory-domain`.

Status of each rule: **D** decided by the owner · **B** built and verified in code · **P** proposed, needs the owner's
yes · **O** open question. Source in brackets. `[delegated 2026-12-10]` and `[delegated 2026-12-13]`: the owner asked Claude to settle these business-logic
choices without asking; they count as D and the owner may veto any of them. Reasons: `docs/archive/audits/business-rules-audit-2026-12-13.md`.

## 1. Stores and accounts
- D One database, `store_id` on every row; one account and phone per store [decisions 2026-11-30].
- D Staff sign in by phone with a one-time code (WhatsApp or Telegram). No passwords [per-store auth].
- B Customers may order as guests. Sign-in is optional.
- D A deleted store is soft-deleted for 30 days, then purged [decisions, store-deletion].
- D A store can use its own domain in v1, only on our top plan (Pro), not on Start or Biznes and not during the
  free trial; only the owner adds or removes it, in admin. A store that leaves Pro keeps its domain until the end of the month it paid for, then only its subdomain works. It works once our TXT check passes and the certificate is issued; the platform subdomain
  keeps working. A domain belongs to one store [Ilkin 2026-12-13]. Steps and hosting: `docs/design-notes/custom-domains.md`.
- D Roles: owner (everything), seller (counter, orders, stock receipts and counts within limits), courier (own
  deliveries only). In code today `admin` = owner and `staff` = seller; courier is new. Every action and who may do
  it: `docs/design-notes/roles-and-permissions.md` [owner 2026-12-09, [delegated 2026-12-13]]. No manager
  ("Menecer") or warehouse ("Anbardar") role in v1 [Ilkin 2026-12-13, stock audit Q16].
- D A seller types a goods receipt's invoice cost but never sees average cost or margin; for a seller, cost fields
  are write-only [Ilkin 2026-12-13, stock audit Q3]. A seller makes no minus stock correction outside a stocktake: they send the owner a
  request [Ilkin 2026-12-13, stock audit Q4]. A seller cannot release an order's stock reservation [Ilkin 2026-12-13, stock audit Q9].
- D Only the owner can: cancel an order, change the plan, add or remove staff, approve a discount above the limit,
  cancel a goods receipt, confirm a stocktake, write stock off, enter or void expenses, approve a cash difference
  above 5 AZN, approve a seller's return, approve a debt over the limit, write a debt off, confirm a courier
  hand-over a seller accepted, and see cost price and profit [delegated 2026-12-13; debt and hand-over items
  Ilkin 2026-12-13, persona review].
- D A courier sees only orders assigned to them. The customer's phone is hidden 24 hours after delivery; a return
  pick-up is a new assignment and shows the phone again for that task only [delegated 2026-12-13].
- D Removing a staff member ends their sessions at once; their assigned deliveries go back to the owner's list. Their
  past sales, counts and closes keep their name [delegated 2026-12-13].
- D Owner lock-out: the owner may add one recovery phone that can sign in as owner. If both phones are lost, the
  platform owner changes the owner phone after checking identity (store details, last plan invoice, a call); the
  change is logged and the old number gets a message [delegated 2026-12-13].
- D v1 has no store-facing automation: no reminders, digests or automatic cancels; pages compute what they need
  when they run. Nothing cancels, closes or expires by itself: an order, a reservation past its date, an approval
  request or a debt stays as it is until a person acts [Ilkin 2026-12-13, persona review]. Platform maintenance jobs (backup, purge of deleted stores, keep-awake, billing checks) are allowed
  [owner 2026-12-09, delegated 2026-12-10, reworded delegated 2026-12-13].

## 2. Catalog and prices
- D Stock lives only on variants. A simple product has one variant [inventory-domain].
- D Gift wrapping, messages and engraving are services: a variant with `track_stock = false`. Each store decides per
  service whether it costs money [decisions 2026-11-28].
- D Selling below cost is allowed. There is no minimum price [owner, 2026-12-09].
- D A cost price is required when a product or variant is created (0 or more, two decimals, entered by the owner;
  for a service it is its fixed cost, 0 allowed). It is the opening average cost until the first goods receipt. There
  is no "no cost" state, so no screen or report warns about a missing cost [Ilkin 2026-12-13].
- D At go-live, a product brought in with cost 0 needs an explicit choice: a "pulsuz" (free) tick, or a cost
  estimated as a percent of its price, so the margin report is not wrong from the first day [Ilkin 2026-12-13, stock audit Q7].
- D A hidden product is off the storefront but can still be sold at the counter [Ilkin 2026-12-13, stock audit Q11].
- D Price and cost may change at any time and change only what comes after. Each sale and order keeps, as made, its
  list price, charged price, discount split, unit cost and the totals computed from them. Receipts, reports, margin,
  refunds and the cash count read those kept figures, never today's price or cost, and no later edit rewrites a
  past sale [Ilkin 2026-12-13].
- D "Old price" above the price shows a discount badge; the discount percent is computed, never typed [design].
- D Installment text ("X AZN per month") is hidden by default. It may be shown only when the store has a real
  installment partner [owner agreed 2026-12-09].
- D Every product belongs to exactly one category, main or sub [owner 2026-12-10]. Two levels only (B in the API).
- D Category rules (status, manual order, delete moves products, main page shows subcategory products, link
  redirects): `docs/design-notes/categories-and-delivery-methods.md` §2 [design 2026-12-10, boards 38, M17,
  delegated 2026-12-13].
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

## 3. Stock
- D Every quantity change writes one immutable movement with a reason and the user. No other way [inventory-domain].
- D On-hand never goes negative, except a sale an offline till sends late (§5). Reservations lower *available*, not *on hand*, and live in their own table.
- D No stock document is dated in the past in v1: every movement takes the time it is posted, so no cost or old
  margin is recomputed. A goods receipt's invoice date is shown for reference only [Ilkin 2026-12-13, stock audit Q1].
- D An online order reserves its stock when it is placed; the stock leaves on hand when a courier is assigned. A
  cancel before that only releases the reservation [Ilkin 2026-12-13, stock audit Q2]. No pre-order reservations for items not in stock
  in v1 [Ilkin 2026-12-13, stock audit Q13].
- B Online orders check available stock. The counter bypasses the reservation check (the item is in the customer's
  hand) but not the on-hand floor.
- D A counter sale at 0 on hand is blocked; the counter offers a one-tap "I counted, there are N" correction (a
  `stocktake_correction`) and then sells [delegated 2026-12-10].
- B Stocktake counts are blind (the system quantity is not shown while counting).
- D A full stocktake shows every item nobody counted as a "0 sayılacaq" (will be set to 0) list, and the owner
  confirms that list explicitly before the stocktake is posted [Ilkin 2026-12-13, stock audit Q5].
- D Two counters may count the same item; differences must be resolved before the stocktake is confirmed. Each
  counted line keeps the time it was counted; movements after that time are added to the expected quantity, so the
  shop keeps selling while it counts [delegated 2026-12-13].
- D A customer return goes back to stock at the cost on the original sale line. A write-off uses the current weighted
  average cost [delegated 2026-12-13].
- D Write-off reasons the owner picks: damaged, lost, expired, used as a sample or gift. Each is a movement with that
  reason in the note; the loss report groups by it [delegated 2026-12-13].
- D Bundle stock, price and returns: see §11.
- D A cancelled or refused-at-delivery order returns its stock [`RESTOCK_STATUSES`]. Goods a courier had go back
  to stock when the shop receives them, not at the door. For an item the courier does not bring back, the courier
  owes its line price; the owner may waive it [Ilkin 2026-12-13, stock audit Q6].
- D Goods receipts add stock at the entered cost; extra costs (transport) are spread over lines by value. A confirmed
  receipt is never edited, only cancelled and re-entered. A cancel is allowed only while all its quantity is still on
  hand; otherwise the screen lists the short items and nothing changes [delegated 2026-12-13]. No partial cancel in
  v1: goods that arrived short are recorded with "Az gəldi" (received less) instead [Ilkin 2026-12-13, stock audit Q12].
- D "Running out" ("bitir") has one meaning: a forecast from recent sales, with an optional manual minimum per item
  on top [Ilkin 2026-12-13, stock audit Q14].
- D Labels: A4 sticker sheets first, no special printer needed [Ilkin 2026-12-13, stock audit Q15]. Which printer the
  shop uses is open (O, Ilkin).
- D No suppliers in v1: a goods receipt names no supplier and there are no returns to a supplier. Suppliers come
  after v1 [Ilkin 2026-12-13].

## 4. Orders
- D Statuses: pending → phone_verified → courier_assigned → shipped → delivered, with cancelled and
  refused_at_delivery as exits. Allowed transitions are in `order-status.ts` and `set_order_status`.
- D The shop confirms every online order by phone before dispatch. The customer is told it will be confirmed "as soon
  as possible", with no time named [Ilkin 2026-12-13].
- D An order taken by phone or WhatsApp is entered by a seller in admin and starts as `phone_verified`, with no
  confirmation call [Ilkin 2026-12-13].
- D Delivery works exactly as in dukanim.az: the store lists delivery methods (price, free-over amount, days, cities
  reached, pickup flag); the customer picks a city from a fixed list of 73 and sees only methods reaching it; the fee
  is computed, copied onto the order and never typed by hand [owner 2026-12-10, #259, not built]. Details:
  `docs/design-notes/categories-and-delivery-methods.md` §1, board 39.
- D The free-delivery threshold is set per delivery method, not per store [owner 2026-12-10]. The courier fee is
  never a fixed amount: the owner sets each method's fee in settings [Ilkin 2026-12-13].
- D Payment is on delivery (cash or card to the courier), or paid in advance by card-to-card transfer ("kartdan
  karta"). When the transfer shows on the receiving card, staff mark the order "paid, transfer" and type the amount;
  the courier then collects nothing, or only the unpaid rest. "Paid, transfer" is a payment mark on the order, not a
  new order status, so the status list stays as above. A refused or cancelled prepaid order is refunded by transfer
  back [Ilkin 2026-12-13, persona review; mark instead of status by Claude]. Online card payment is a later per-store option (#258).
- D Unreachable customer: the order stays in the daily list with a reminder; the owner cancels manually. After 3
  logged calls without an answer it shows as "no answer" and stays waiting until the owner cancels it. No automatic
  cancel, however long it waits [owner agreed 2026-12-09, delegated 2026-12-13; Ilkin 2026-12-13, persona review].
- D Gift orders: recipient, card text and "hide prices on the packing slip" exist only when the Gift module is on.
  The "remind me next year" feature is cut from v1 [owner agreed 2026-12-09, delegated 2026-12-13].
- D Prices are fixed when the order is placed; a later price change never touches an open order. Order numbers are
  one sequence per store and never reused [delegated 2026-12-13].
- D Before a courier is assigned, staff may change items, quantities, address, city and method. The server
  recomputes stock, fee and total; if the total goes up, the customer confirms by phone again. After a courier is
  assigned the order is not edited: it is cancelled and placed again [delegated 2026-12-13].
- D An item missing at the phone confirmation (stock was wrong): with the customer's yes the line is swapped or
  removed; the stock gets a correction with a reason; if the customer says no, the order is cancelled [delegated 2026-12-13].
- D Partial refusal at the door: the courier marks the refused lines, the order is delivered and those lines go back
  in stock when the shop receives them (damaged ones written off; §3), and the fee is charged. A full refusal collects no fee; the shop pays the
  courier as agreed between them [delegated 2026-12-13].
- D Pickup and post methods reuse the existing statuses (no new statuses): `courier_assigned` reads "ready" or
  "handed to post" by method, `delivered` reads "handed over" or "arrived" [delegated 2026-12-10].
- D The owner's WhatsApp gets: new order, refusal at delivery, an item reaching its low-stock level, a cash close with
  a difference, a staff approval request (always on). Each is a switch in Settings; no daily digests
  [delegated 2026-12-10, board 30].

## 5. Counter (point of sale)
- D Counter payment methods are four: cash, card (the POS terminal), kartdan karta (the customer transfers to the
  store's card) and Borc (debt). "Other" is dropped: transfers were what it was used for. A sale may mix methods
  [Ilkin 2026-12-13, persona review; "Other" dropped by Claude].
- D Offline till: with no internet, cash and terminal sales go on for at most 24 hours. Receipts stay on the device
  and are sent oldest first when it is back. Returns, Borc, kartdan karta, customer search and discount codes wait
  for the server. A late sale may take stock to −1; the owner fixes it by a count [Ilkin 2026-12-13]. Only devices the owner
  registered can sell offline, and the server, not the device, decides that a sale was made offline [Ilkin 2026-12-13, stock audit Q8].
- D A plain non-fiscal receipt is enough for the first shop; no VÖEN or address fields [decisions 2026-11-13,
  2026-11-28; the accountant confirmed].
- O For every other store, our receipt prints "Daxili satış qeydi, fiskal çek deyil" and any fiscal receipt the law
  asks for stays the store's own duty on its own cash register or POS. Interim wording until the accountant confirms
  it for platform stores [audit 2026-12-13 C1].
- D No gift certificates or store credit [decisions 2026-11-18].
- B The owner can apply `owner_discount` on a sale.
- D One discount limit per seller: price changes and sale discounts together may lower a sale by at most 10% of its
  list total (the owner can set 0–30% per store). Above it, or when the total falls below cost, the owner approves
  on the phone. The owner has no limit; a sale below cost is flagged in the margin report [owner 2026-12-09, board
  M15, merges the old price-change and discount rules, delegated 2026-12-13].
- D Discounts add up only this way: one coupon per order; coupons work online only in v1; the counter uses the
  discount limit; bundles take no coupon or discount on top. A percent discount is spread over the lines it covers,
  rounded per line to 1 qəpik (half up), and the last line takes the rounding difference [delegated 2026-12-13].
- D Coupons: percent or fixed, optional minimum order, total and per-customer uses, scope (all, category,
  product), start and end dates; a cancelled order gives the use back [built, ORD-016; delegated 2026-12-13].
- D Credit sale (nisyə) is in v1 as a simple payment method, "Borc", at the counter only (not online). A debt sale
  needs the customer's name and phone; part of a sale may be paid and the rest left as debt. The debt adds up on the
  customer card, and a debts page lists who owes how much and since when, oldest first. [Ilkin 2026-12-13, persona review]
- D Debt limit, per customer: the store default is 100 AZN; the owner changes it in settings, and 0 turns "Borc" off
  [Ilkin 2026-12-13]. The owner may also set one customer's own limit, higher or lower (0 blocks debt for that
  customer); it replaces the default for them. The check is the customer's balance after the sale: a seller may give
  debt up to the limit, above it the owner approves on the phone, as for the discount limit. The owner has no limit.
- D Lowering a limit never changes a debt already given: the customer keeps their balance and repays as before, but
  gets no new debt until the balance is under the new limit. Repayments are always accepted.
- D A debt unpaid for more than 30 days (the owner changes the number) shows as overdue on the debts page and the
  customer card. A customer with an overdue debt gets no new debt from a seller, only with the owner's approval.
  This is shown when the page opens; no job runs and nothing is sent.
- D Only the owner changes the default, a customer's limit or the overdue days. Every change is logged with the old
  and new value, who and when [limit rules Claude 2026-12-13, analysed at Ilkin's ask].
- D A cap on all open customer debt in the store together is in v1 [Ilkin 2026-12-13]. It is on by default at
  1000 AZN; the owner changes the amount in settings or turns the cap off with a switch (off means no cap; 0 means
  every new debt needs the owner). The check is the total open debt after the sale: up to the cap a seller sells
  within the customer rules above, above it every new debt needs the owner's approval on the phone, even inside the
  customer's own limit. The owner has no limit and sees a warning. Repayments and write-offs lower the total, and
  courier debt is not counted. The debts page shows the total and the cap at the top. Lowering the cap changes no
  debt already given. Changes are logged as above [default, switch and 0 Claude 2026-12-13].
- D A debt sale is revenue and profit on the day of the sale, and its stock leaves then. Its unpaid part is not in
  expected cash or the bank balance until it is paid. Repayment is recorded on the customer card: amount, method
  (cash, card terminal or kartdan karta), who took it. Part payments are allowed and pay the oldest debt first. Only
  the owner can write a debt off, with a reason; the write-off shows as a loss in reports and the sale stays as it
  was. No reminders are sent (§1, no automation) [Claude, on Ilkin's yes to the persona's proposal].
- D Returns within 14 days, found by receipt or order number. Per line: quantity and reason. Damaged goods do not go
  back to stock (written off at cost). Refund in cash from the box, on the card terminal or by kartdan karta; for an online
  order, in cash at the shop, through the courier or by kartdan karta. The delivery fee is refunded only when the whole order comes back. A
  seller's return needs the owner's approval. A return is never edited [delegated 2026-12-10, board 42]. An
  exchange where no money goes out needs no approval [Ilkin 2026-12-13, stock audit Q10].
- D The 14 days are for change of mind (unused, with the receipt or order number). A faulty item is refunded,
  repaired or exchanged under the consumer law with no 14-day limit. Engraved or personalised items and services
  are not returned for change of mind [delegated 2026-12-13].
- D A refund goes back the way the customer paid: card to card, cash to cash, kartdan karta to kartdan karta. A
  return of a debt sale first lowers the debt; only the part already paid goes back as money. A line bought with a
  coupon refunds what was actually paid for it [delegated 2026-12-13; kartdan karta and debt Ilkin 2026-12-13, persona
  review].

## 6. Money
- D Cash close is a blind count by denomination (200 AZN down to 1 qəpik): the person counting sees the expected
  amount only after entering the count. On a difference the screen asks for a recount, then a reason. A seller's
  difference over 5 AZN needs the owner's approval. The closer picks how much stays in the box for tomorrow; the rest
  is recorded as taken out, with who took it. A closed day is not edited [delegated 2026-12-10, research: Shopify,
  Lightspeed and KORONA cash-handling guides; board 32, M13].
- D Expected cash = opening amount (counted when the box opens) + cash sales + cash from couriers + debt repaid in
  cash − cash refunds − expenses and take-outs recorded during the day. Every non-sale cash movement needs a reason and a name.
- D Courier settlement counts only delivered cash orders. Card payments on the courier's terminal are not cash. The
  owner or a seller ticks the orders whose cash was handed over and enters the amount; a shortfall stays as the
  courier's debt, an excess is not accepted. The courier can get a WhatsApp receipt [delegated 2026-12-10; seller
  Ilkin 2026-12-13, persona review].
- D When a seller accepts the hand-over, the cash goes into the box and expected cash at once, and the hand-over shows
  "waiting for the owner" until the owner confirms it. The owner confirms, or reopens it with a reason; a reopened
  hand-over is corrected by a new entry, never edited. Proposal from the persona review, used as the default until
  Ilkin says otherwise [Ilkin agreed a seller can accept 2026-12-13; owner check proposed by Claude].
- D Expenses (#279): rent, utilities and similar; reports show net profit = gross profit − expenses. Buying stock
  is never an expense. Owner take-outs reduce cash but are not expenses [delegated 2026-12-13]. Every expense
  records whether it was paid in cash or from the bank [Ilkin 2026-12-13, money page].
- D Non-sale cash movements are one fixed list: expense, owner take-out, top-up, deposit in, deposit refund, courier
  hand-over, cash refund, debt repayment. Expected cash uses only these [delegated 2026-12-13].
- D One cash box per store in v1; sellers share it and the close is one count. Expected cash covers everything since
  the last close, so a close after midnight still covers the day it belongs to [delegated 2026-12-13].
- D Reservation deposits are paid by a recorded method and count in that day's cash or card totals. At pick-up the
  deposit is part of the payment. A cancel before the hold date refunds it in full the way it was paid. After the
  hold date the owner decides to refund or keep it, with a reason; the reservation slip says so [delegated 2026-12-13].
- D Courier cash: extra cash handed over is recorded and marked for the owner to check, never kept silently. A
  courier whose debt passes the store's limit (default 200 AZN) gets no new cash orders until it is settled [delegated 2026-12-13].
- D Profit on each sale uses the unit cost kept on that sale (the weighted average purchase cost at that moment), so
  every sale has a cost and none is left out [Ilkin 2026-12-13].
- D Card money arrives 1–3 business days after the sale. Each store has one bank balance, tracked the way the till
  tracks cash. The owner enters a starting balance once and sets the bank commission rate in Settings
  [Ilkin 2026-12-13, money page].
- D Expected bank balance = starting balance + card sales (counter, courier terminal, card deposits) + kartdan karta
  received (counter, prepaid orders, debt repayments) − card and kartdan karta refunds − expenses paid from the bank −
  owner transfers out − estimated commission [Ilkin 2026-12-13, money page; card refunds and deposits added by
  Claude to match §5 and the deposit rule; kartdan karta Ilkin 2026-12-13, persona review].
- D Kartdan karta money is its own method with its own box on the money page (sum per day) and its own refund path. It
  goes into the bank balance like card sales, but it arrives at once, so it is never "in transit", and it carries no
  commission. Settings name the receiving card in words only (for example "Birbank, owner"); no card number is
  stored. If transfers land on a different account from the terminal payouts, v1 still keeps one bank balance and the
  balance check shows the gap; a second balance is a later option [Ilkin 2026-12-13, persona review; one balance by Claude].
- D Card sales show as "in transit" per day until the owner marks that day's payout received and types the amount
  that arrived; the difference from the day's card sales is recorded as commission. Opening a day lists its receipts.
  Default: the bank pays one sum per day. Open question, Ilkin does not know yet: check a bank statement for one
  transfer per day or one per payment. If it is per payment, the owner ticks the payments each transfer covers
  (several at once allowed) and types the amount; the difference is still commission, and unticked payments stay in
  transit [Ilkin 2026-12-13, money page; per-payment handling by Claude].
- D From time to time the owner types the real balance from the bank app. On a difference they pick a reason, as in
  a cash count: in transit, commission difference, unrecorded expense or unknown. Checks are kept, never edited
  [Ilkin 2026-12-13, money page].

## 7. Plans and trial
- D Plans 19 / 49 / 99 AZN per month [PR 165]. Trial and billing are not built yet (#260, #232).
- D When the 14-day trial ends without a chosen plan, the store pauses (the storefront stops taking orders) and the
  admin asks the owner to choose a plan to continue [owner 2026-12-10].
- D Yearly billing stays: a year costs 10 months' price [owner 2026-12-10].
- D No multi-location (branches, separate warehouses) in v1 [owner 2026-12-09].
- D Billing is manual in v1: the owner picks a plan, gets an invoice with the bank details and pays by transfer, then
  presses "I paid". The store stays open up to 3 days while the platform owner checks the transfer in the platform
  admin and confirms it [delegated 2026-12-10, boards 40, 44].
- D Limits count visible products and staff seats. A hidden product counts while it has stock and stops counting
  at 0 [Ilkin 2026-12-13, stock audit Q11], so hiding frees a slot only for an item with no stock. At the limit a dialog offers the
  next plan or hiding products [delegated 2026-12-10, board 41]. A downgrade below the shown products asks the owner
  to hide products first [delegated 2026-12-13].
- D "I paid" with no transfer found after 3 days: the store pauses and the admin says why. A yearly plan cancelled
  early runs to its end with no refund. A leaving store can export products, orders and customers before the purge
  [delegated 2026-12-13].
- D A paused store shows a "temporarily closed" page with status 503; order tracking and policy pages stay open; the
  admin stays usable but takes no new orders. Trial end and pause are checked when a request runs, not by a
  scheduler [delegated 2026-12-10, board 41].

## 8. Language and copy
- D Storefront in AZ, RU, EN; every new string in all three dictionaries (test enforces it).
- D Admin uses plain words from the glossary in the admin audit; no accounting terms the owner would not use [delegated 2026-12-13].
- D Admin languages: AZ and RU [delegated 2026-12-13].

## 9. Design
- D Base theme "D": one font family (Geologica), the owner picks one accent colour, the accent fills but is never text
  colour, text and prices are ink, radius 6/10/16, no card shadows [design 2026-12-09].
- D Gift is a module, off by default. The base storefront has nothing gift-related [design 2026-12-09].
- D Per-store-type theme packs (gift, campaign, premium) are parked.

## 10. Customers and their data
- D Order records with the customer's name, phone and address are kept as long as tax and returns need them
  (assumed 5 years, to confirm with the accountant). There is no in-app removal in v1: on a customer's request
  the name, phone and address are cleared by hand in the database on closed orders past the return window; items
  and amounts stay. An admin removal button comes after v1 [Ilkin 2026-12-13].
- D Messages to customers are only about their own order in v1. No marketing list or offers without a separate yes
  from the customer [delegated 2026-12-13]. No back-in-stock notice in v1: a sold-out product shows "Bitib" and a
  button to write the shop on WhatsApp; the notice comes after v1, with the customer's own yes [Ilkin 2026-12-13].
- D Reviews are in v1, from signed-in customers with a delivered order for that product. A new review stays hidden;
  the product page shows only approved ones. The owner approves or hides it, never edits it [delegated, Ilkin 2026-12-13].

## 11. Bundles (gift boxes)
Worked numbers and reasoning: `docs/design-notes/bundles.md`. The model (shop-designed boxes prepared ahead, with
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
  Sellers never sell a box below its price; the owner's sale discount spreads over all lines after the box split.
  Above-standard selling applies to the box as one line, and the split uses the price actually charged.
- D A whole box back unopened and complete within 14 days: the price paid is refunded and the box goes back to box
  stock. Opened or incomplete, change of mind: refund the shares of the returnable parts brought back (services and
  personalised parts are not refunded); they go to their own stock. Faulty: full refund. A part line with qty > 1
  refunds its share per unit rounded half up; the last unit takes what is left.
- D At the door the courier can refuse a whole box (back to box stock) or single parts (removed at their share,
  back to their own stock).
- D A hidden part blocks new batches but not boxes already prepared; a variant in a box recipe cannot be deleted.
  Box price edits change future sales only. Part price changes recompute "bought separately" and the saving badge.
- D The till adds a box by barcode or search as one line, parts listed under it; loose parts are not turned into a
  box. Receipts print the box with its price and the parts without prices. Stocktake counts boxes as their own item.
  Reports show boxes as their own row; assembly losses show in the loss report.
