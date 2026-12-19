# §4. Orders

Status letters and sources: `docs/business-rules.md`.

- D Statuses (v2, #493): pending → phone_verified → (preparing) → ready_for_dispatch → shipped → delivered, with
  cancelled and refused_at_delivery as exits and delivery_failed as a detour: a failed attempt goes back to
  ready_for_dispatch or is cancelled. ready_for_dispatch was courier_assigned (renamed, history keeps the old text);
  preparing is optional, behind the store setting `delivery_preparing_step` (off by default). A pickup order goes
  from ready_for_dispatch straight to delivered and is never shipped (one shipped before #493 still finishes from
  shipped). Allowed transitions are in `order-status.ts` and `set_order_status` [owner 2026-12-19, epic #515].
- D The shop confirms every online order by phone before dispatch. The customer is told it will be confirmed "as soon
  as possible", with no time named [Ilkin 2026-12-13].
- B An order taken by phone or WhatsApp is entered by a seller in admin and starts as `phone_verified`, with no
  confirmation call [Ilkin 2026-12-13; built S9, `/admin/orders/new`].
- D Delivery works exactly as in dukanim.az: the store lists delivery methods (price, free-over amount, days, cities
  reached, and who carries its orders: own courier, external service such as Bolt or Wolt, post or pickup [owner
  2026-12-19, #492]); the customer picks a city from a fixed list of 73 and sees only methods reaching it; the fee
  is computed, copied onto the order and never typed by hand [owner 2026-12-10, #259]. Built in S10; a store with no
  methods keeps the old settings fee until the owner adds one (removed after v1). Details:
  `docs/archive/design-notes/categories-and-delivery-methods.md` §1, board 39.
- D The free-delivery threshold is set per delivery method, not per store [owner 2026-12-10]. The courier fee is
  never a fixed amount: the owner sets each method's fee in settings [Ilkin 2026-12-13].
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
  The "remind me next year" feature is cut from v1 [owner agreed 2026-12-09, delegated 2026-12-13].
- D Prices are fixed when the order is placed; a later price change never touches an open order. Order numbers are
  one sequence per store and never reused [delegated 2026-12-13].
- D Before a courier is assigned, staff may change items, quantities, address, city and method. The server
  recomputes stock, fee and total; if the total goes up, the customer confirms by phone again. After a courier is
  assigned the order is not edited: it is cancelled and placed again [delegated 2026-12-13]. Built in S9 and S10 (city and
  method; on an old order a typed fee that raises an existing fee asks again; a method order takes no typed fee).
- D An item missing at the phone confirmation (stock was wrong): with the customer's yes the line is swapped or
  removed; the stock gets a correction with a reason; if the customer says no, the order is cancelled [delegated 2026-12-13].
- D Partial refusal at the door: the courier marks the refused lines, the order is delivered and those lines go back
  in stock when the shop receives them (damaged ones written off; §3), and the fee is charged. A full refusal collects no fee; the shop pays the
  courier as agreed between them [delegated 2026-12-13].
- D Pickup and post: `ready_for_dispatch` reads "ready to collect" or "ready to send" by method, `delivered` reads
  "handed over" or "arrived" [delegated 2026-12-10; #493 replaces the courier_assigned reading].
- D The owner's WhatsApp gets: new order, refusal at delivery, an item reaching its low-stock level, a cash close with
  a difference, a staff approval request (always on). Each is a switch in Settings; no daily digests
  [delegated 2026-12-10, board 30].
- D Couriers (built S10) [delegated 2026-12-13]: owner or seller assigns a staff member with the courier role to a
  confirmed delivery order; it moves to `ready_for_dispatch` in the same step, and the courier can be changed until it
  leaves, and again after a failed attempt. A pickup order takes no courier. The courier sees only their own open deliveries and those finished in
  the last 24 hours (the phone hidden once finished), starts, marks delivered or refused, and writes a note. A
  courier whose role changes leaves their open deliveries for the owner to reassign. Sellers move orders along;
  cancel and a typed fee stay with the owner. A delivery order with no delivery method also needs a courier to
  go on the way when the store has at least one courier; a store with no courier delivers as before.
- D Who carries an own-courier order (#494, owner 2026-12-19, BR-11, BR-12, Q-12): a courier, the owner or a seller.
  The owner and sellers may carry orders unless the owner turns the store setting off (on by default; it turns back
  on by itself when the last courier leaves while own-courier orders wait). The carrier is needed only when the
  order goes on the way (shipped, DL023); external, post and pickup orders need none. When the owner or a seller
  hands an order over they record cash or card: the money goes straight into the cash box or card money and no
  courier debt is created. The cash box counts since its last close, so cash recorded after a close counts in the
  next one. A seller who leaves the team leaves the open orders they carry.
- D Bolt, Wolt and post orders (#495, owner 2026-12-19, FR-03, BR-13, BR-14, Q-01): no person carries them. The owner
  or a seller hands the order to the service from ready_for_dispatch; that moves it to shipped. The service's name is
  needed (the method's default service when left empty, DL024), a post order also needs its tracking number (DL025),
  and the order goes only once it is paid in full by transfer (prepaid only at first, DL029). What the shop paid the
  service is kept on the order and shown on the margin report as delivery services, apart from the delivery fee.
