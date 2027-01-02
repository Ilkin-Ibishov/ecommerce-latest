# §4. Orders

Status letters and sources: `docs/business-rules.md`.

- D Statuses (v2, #493): pending → phone_verified → (preparing) → ready_for_dispatch → shipped → delivered, with
  cancelled and refused_at_delivery as exits and delivery_failed as a detour: a failed attempt goes back to
  ready_for_dispatch or is cancelled. ready_for_dispatch was courier_assigned (renamed, history keeps the old text);
  preparing is optional, behind the store setting `delivery_preparing_step` (off by default). A pickup order goes
  from ready_for_dispatch straight to delivered and is never shipped (one shipped before #493 still finishes from
  shipped). Allowed transitions are in `order-status.ts` and `set_order_status` [owner 2026-12-19, epic #515].
  In preparing, as in phone_verified, a raised total waits for the customer's yes before a courier. Until #499 an
  order in preparing is not edited (lines, contact or delivery): it is cancelled and entered again. A pickup order's
  ready step reads "ready for pickup".
- D The shop confirms every online order by phone before dispatch. The customer is told it will be confirmed "as soon
  as possible", with no time named [Ilkin 2026-12-13].
- B An order taken by Instagram, WhatsApp, phone or other is entered by a seller in admin and starts as `phone_verified`, with no
  confirmation call [Ilkin 2026-12-13; built S9, `/admin/orders/new`].
- D Every order is named by a running number per store from #1001 (`orders.order_number`, given by the database at
  insert from the store's counter, never changed), on every screen, print, export and message. Links keep the id, so
  old links still open; admin search finds "1001", "#1001" and the old 8-character code [owner 2026-12-25, #715].
- D Delivery works exactly as in dukanim.az: the store lists delivery methods (price, free-over amount, days, cities
  reached, and who carries its orders: own courier, external service such as Bolt or Wolt, post or pickup [owner
  2026-12-19, #492]); the customer picks a city from a fixed list of 73 and sees only methods reaching it; the fee
  is computed, copied onto the order and never typed by hand [owner 2026-12-10, #259]. Built in S10; a store with no
  methods keeps the old settings fee until the owner adds one (removed after v1). Details:
  `docs/archive/design-notes/categories-and-delivery-methods.md` §1, board 39.
- D A delivery address is the required text plus optional building, entrance, floor, apartment and landmark (each up
  to 100 characters), entered at checkout and on the phone-order form. Staff and the courier see them; the courier
  only while the order is open (ready_for_dispatch, shipped or delivery_failed) [owner 2026-12-19, delivery technical document FR-18,
  BR-19; issues #500, #503]. Changing the text address or moving the order to pickup clears the details. Built in #500.
- D Customers keep an address book (up to 10 per account, one default, per store and visible only to them). The
  first online order saves its address as the default unless the customer unticks "Save this address"; the same
  text in the same city is not saved twice, it only refreshes the saved details, unless both have map pins more than
  50 m apart.
  A gift address is saved but never as the default. The order keeps its own copy, so editing or deleting a saved
  address never changes an order; deleting the default makes the most recently used non-gift address the default.
  Phone orders do not write to the book. The old single profile address moved into the book [owner 2026-12-19,
  delivery technical document FR-20, BR-17, BR-18, BR-21; issue #501]. Built in #501.
- D At checkout the customer may pin the delivery point on a Google map (search, click or drag, or their own
  location). The pin is optional and never replaces the text address; it must be inside Azerbaijan. The order and a
  saved address keep it with its source (suggestion or pin); an address change or a move to pickup clears it. The map
  loads only when the customer opens it, and without a key the shop works by text alone [owner 2026-12-19, delivery
  technical document FR-17, 9.3; issue #502]. Built in #502.
- D With a pin, every map link opens the exact point (Google Maps, Waze, Yandex Maps, Apple Maps and the phone's own
  app); without one they search the text address. The courier's card has Directions (Google Maps, driving) and gets
  the pin only while the order is open, like the details and the phone. The admin order page links to Google Maps
  [owner 2026-12-19, delivery technical document 9.2, FR-19, BR-19; issue #503]. Built in #503.
- D On a phone or WhatsApp order, staff may paste the location the customer sent (a Google Maps link, a
  maps.app.goo.gl short link or "lat, lng"); the server reads the pin, follows a short link only while it stays on a
  Google domain, and refuses other sites. An unreadable link shows a message and the order goes on with the text
  address [owner 2026-12-19, delivery technical document 12.2, FR-23, E-20; issue #505]. Built in #505; the date and
  slot on phone orders come with scheduled delivery (#508).
- D After ordering, sellers change the delivery address, details and pin until the order is shipped; after that
  only the owner, with a reason, and the courier's screen says the address changed. The courier of an open delivery
  can mark the pin wrong and save where they stand (source courier_fix). Every change, the courier's included, is kept
  with the old and new values; the customer's saved addresses are not changed. A city change stays in the order edit
  (with its fee and reconfirm rules) [owner 2026-12-19, delivery technical document 12.2, FR-21, FR-22; issue #504].
  Built in #504; the courier sees the change when their list reloads, and offering the courier's pin to the customer
  at their next checkout is left for later.
- D The free-delivery threshold is set per delivery method, not per store [owner 2026-12-10]. The courier fee is
  never a fixed amount: the owner sets each method's fee in settings [Ilkin 2026-12-13].
- D Every online, phone and WhatsApp order of a store with delivery methods says how the customer gets it (pickup or
  delivery) and when: "as soon as possible" or a day up to today + 30. Pickup follows the same rules and asks for no
  city or address. The cutoff is 15:00 for both and every day is a working day [Ilkin 2026-12-22] unless the owner closes that day in Settings › Delivery › Closed days (#714) [Ilkin 2026-12-25]. Hours
  are offered only in a store that switches them on (next rule) [owner 2026-12-23, #617]. All days are Asia/Baku. The promise counts from
  today, or from tomorrow at or after the cutoff, plus the method's days; it is stored on the
  order and later edits of the method or settings never move it. A method without days promises nothing. Stock is held at
  placement; an order due more than 2 days ahead is not listed as an aged hold. [Ilkin 2026-12-22,
  #506, #508]. Built for checkout, phone and WhatsApp orders and the order pages; the API refuses an order of such a
  store without a time answer. Details: `docs/archive/design-notes/delivery-v2-phase-3.md`.
- D A store may switch on delivery time windows (off by default, and off it works as before). The owner keeps windows
  for delivery and for pickup in Delivery settings, each with an optional order limit. After the day the customer
  picks one of that day's windows; a full one shows as full and cannot be chosen, and a kind with no window asks for
  the day only. "As soon as possible" has no hours. A window starting within the store's lead time (2 hours unless the
  owner sets 30 minutes to 4 hours) is neither offered nor accepted. The order keeps a copy of its hours, so editing or
  deleting a window moves no order. Reverses the "no hours" part of the 2026-12-22 rule [owner 2026-12-23, #617].
- D The admin order list filters open orders by the day they are due (`promised_to`, Asia/Baku): Bu gün, Sabah,
  Gecikən. An order that has not left (#614) is late once its day has passed, an "as soon as possible" estimate too, or
  when its chosen hours have started today; the badge and the list share this rule [#507; ASAP estimates count as late
  by Claude 2026-12-23, the owner may reverse]. Built in `lib/order-due.ts`.
- D Payment is on delivery (cash or card to the courier), or paid in advance by card-to-card transfer ("kartdan
  karta"). When the transfer shows on the receiving card, staff mark the order "paid, transfer" and type the amount;
  the courier then collects nothing, or only the unpaid rest. "Paid, transfer" is a payment mark on the order, not a
  new order status, so the status list stays as above. A refused or cancelled prepaid order is refunded by transfer
  back [Ilkin 2026-12-13, persona review; mark instead of status by Claude]. Online card payment is a later per-store option (#258).
  Built in S9 (the refund is S11).
- D Unreachable customer: the order stays in the daily list with a reminder; the owner cancels manually. After 3
  logged calls without an answer it shows as "no answer" and stays waiting until the owner cancels it. No automatic
  cancel, however long it waits [owner agreed 2026-12-09, delegated 2026-12-13; Ilkin 2026-12-13, persona review]. Built in S9.
- D Online order hold cap & stale holds (#440 / F-07): a customer account may hold at most 3 `pending` online orders
  at once (4th is refused with 429; moving to `phone_verified` or `cancelled` frees a slot), and the order's
  `customer_phone` comes from the verified account phone rather than the checkout body. Orders in `pending`,
  `phone_verified` or `preparing` whose active `order_hold` reservations are older than 48 hours (configurable) surface in a
  read-time list on Today and Orders for owner and sellers (cancel stays owner-only) [Ilkin 2026-12-16, #440].
- D Gift orders: recipient, card text and "hide prices on the packing slip" exist only when the Gift module is on.
  Who pays, who the courier calls and the data are in `docs/archive/design-notes/gift-flow-287.md` [Claude, delegated 2026-12-24].
- D A gift's packaging is one ordinary line of the gift order (coupons and returns count it), from the product the owner
  picks; that product may be hidden and still sells online, added only to gift orders (gift-flow-287.md §6) [Claude, delegated 2026-12-31].
  The "remind me next year" feature is cut from v1 [owner agreed 2026-12-09, delegated 2026-12-13].
- D Prices are fixed when the order is placed; a later price change never touches an open order. Order numbers are
  one sequence per store and never reused [delegated 2026-12-13].
- D Before a courier is assigned, staff may change items, quantities, address, city and method. The server
  recomputes stock, fee and total; if the total goes up, the customer confirms by phone again. After a courier is
  assigned the order is not edited: it is cancelled and placed again [delegated 2026-12-13], except for an item missing
  or damaged at packing (#499 below). Built in S9 and S10 (city and
  method; on an old order a typed fee that raises an existing fee asks again; a method order takes no typed fee).
- D An item missing at the phone confirmation (stock was wrong): with the customer's yes the line is swapped or
  removed; the stock gets a correction with a reason; if the customer says no, the order is cancelled [delegated 2026-12-13].
- D Partial refusal at the door: the courier marks the refused lines, the order is delivered and those lines go back
  in stock when the shop receives them (damaged ones written off; §3), and the fee is charged. A full refusal collects no fee; the shop pays the
  courier as agreed between them [delegated 2026-12-13].
- D Pickup and post: `ready_for_dispatch` reads "ready to collect" or "ready to send" by method, `delivered` reads
  "handed over" or "arrived" [delegated 2026-12-10; #493 replaces the courier_assigned reading].
- D Customer WhatsApp order messages (#615, owner 2026-12-23): **one message per order**, sent only when the order
  goes on the way (`shipped`). It carries the final items and quantities, delivery fee, total, what is already paid by
  transfer and what is still due at the door, and, for an order with a customer account, a link to the customer's
  order page on the store's primary domain (`/{locale}/orders/:shortId`, sign-in still required). Creating an order,
  setting or changing the delivery fee, editing the order, and moving it to `phone_verified`, `ready_for_dispatch`,
  `delivered`, `refused_at_delivery` or `cancelled` send no customer WhatsApp message. An old failed `order_confirmed`
  or `delivery_fee_set` row is never sent again by retry.
- D Owner alerts (#615, owner 2026-12-23): no new owner WhatsApp messages are added; owner alerts belong in the admin
  notification centre (`/admin/notifications`). Built there: new order, failed delivery attempt and refusal at the door
  (each at the time it happened). Low stock, a cash close with a difference and staff approval requests are not built
  as alerts yet. Replaces the earlier owner WhatsApp rule [delegated 2026-12-10, board 30].
- D Couriers (built S10) [delegated 2026-12-13]: owner or seller assigns a staff member with the courier role to a
  confirmed delivery order; it moves to `ready_for_dispatch` in the same step, and the courier can be changed until it
  leaves, and again after a failed attempt. A pickup order takes no courier. The courier sees only their own open deliveries and those finished in
  the last 24 hours (the phone hidden once finished), starts, marks delivered or refused, and writes a note. A
  courier whose role changes leaves their open deliveries for the owner to reassign. Sellers move orders along;
  cancel and a typed fee stay with the owner. A delivery order with no delivery method also needs a courier to
  go on the way when the store has at least one courier; a store with no courier delivers as before.
- D Who carries an own-courier order (#494, owner 2026-12-19, BR-11, BR-12, Q-10, Q-12, E-08, E-09): a courier, the
  owner or a seller. The owner and sellers may carry orders while the store setting is on; unset, it is on only in a
  store with no courier. It turns on by itself, with a note in the owner's inbox, when the last courier leaves while
  own-courier orders wait. The carrier is needed only when the order goes on the way (shipped, DL023); external, post
  and pickup orders need none. At the door refused lines lower what is paid, as on a courier's delivery. The owner's
  cash goes straight into the cash box and any card payment into card money; a seller's cash is handed over like a
  courier's and waits for the owner. A courier or seller who leaves with an order on the way sends it back to
  ready_for_dispatch with nobody carrying it; their other open orders lose their carrier.
  A service or post order with money still to collect is not delivered (DL029): such orders are prepaid only.
- D Bolt, Wolt and post orders (#495, owner 2026-12-19, FR-03, BR-13, BR-14, Q-01): no person carries them. The owner
  or a seller hands the order to the service from ready_for_dispatch; that moves it to shipped. The service's name is
  needed (the method's default service when left empty, DL024), a post order also needs its tracking number (DL025),
  and the order goes only once it is paid in full by transfer (prepaid only at first, DL029). What the shop paid the
  service is kept per trip (a redelivery adds a trip), seen only by the owner, and shown on the margin report as
  delivery services, apart from the delivery fee; a report narrowed to one category leaves it out.
- D Failed delivery attempts (#496, owner 2026-12-19, FR-05, FR-06, BR-15, Q-11): the courier, a seller or the owner
  records why an order on its way was not delivered (not home, no answer, wrong address, moved to another day, other
  with a note) and, if known, the next day (today to 30 days ahead, Baku time); the order moves to delivery_failed,
  appears in the admin notification centre, and the owner gets a WhatsApp message only when
  `delivery_failed_owner_whatsapp` is explicitly turned on (off by default for new stores; #615, owner 2026-12-23). A seller sends it out again
  (ready_for_dispatch, keeping its courier; a service or post order is handed over again); after
  `delivery_max_attempts` attempts (3 when unset) only the owner does. Only the owner cancels a failed order and says
  who caused it: the customer's fault keeps the delivery fee out of a transfer already paid, the shop's refunds all of
  it. The money goes back as a transfer back with no goods, at most what is due; the transfers it was worked out from
  are not voided afterwards. These three moves happen only through their own steps (DL032), never through the plain
  status change.
- D Cancel on the way and cancel reasons (#497, owner 2026-12-19, FR-07, BR-16, G-05): the owner may cancel a shipped
  order, with a reason (DL039), and no one else may (DL044); the goods stay with the courier or service and go back
  to stock only when the shop receives them, as after a refusal. An order placed before S4 is refused at the door
  instead (DL045). Every cancel records who made it (owner, staff, customer or system); a cancel from the order page
  always carries the owner's reason, and a cancel after a failed attempt carries the owner's reason or whose fault it
  was. Both are kept apart from the order and read only by the owner (a customer does not see the reason); the order
  page shows them and the orders export has both columns.
- D Moving a courier's orders (#498, owner 2026-12-19, AU-04, FR-24): when a courier cannot come, the owner or a seller
  moves that person's ready_for_dispatch orders to another courier, or to the owner or a seller while self-delivery is
  on, in one step; the usual checks for a new carrier apply (debt limit, self-delivery), and one refused order moves
  none. An order on its way moves only by the owner and with a reason, since the goods are with the first courier;
  from then on the new carrier collects its cash and answers for its goods. Each move is written to the audit log
  on the order (owner's Audit page); a history list on the order page is a later step.
- D Missing or damaged at packing (#499, BR-20, AU-07): while an order is preparing or ready_for_dispatch, the owner
  may swap or remove its lines with the customer's yes, a reason, and whether the item was not found or damaged; the
  units that leave the order are written off and show on the loss report. Only the owner, since it writes stock off
  (roles table; Claude, as the safer reading of BR-20). Name, address and delivery do not change here. On a ready order
  only the difference moves in stock. The server prices the fee and total again; if the total goes up, the order does
  not leave (shipped, or handed over at the counter) until the customer confirms by phone. If the customer says no, the
  order is cancelled as usual. Once the goods have been out with a courier (an attempt), the lines no longer change.
  This is the only change of lines after a courier is assigned; each one goes to the audit log with its reason.
