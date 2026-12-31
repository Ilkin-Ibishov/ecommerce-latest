# §5. Counter (point of sale)

Status letters and sources: `docs/business-rules.md`.

- D Counter payment methods are four: cash, card (the POS terminal), kartdan karta (the customer transfers to the
  store's card) and Borc (debt). "Other" is dropped: transfers were what it was used for. A sale may mix methods
  [Ilkin 2026-12-13, persona review; "Other" dropped by Claude].
- D The till shows the store's favourites: at most 5 products in the order they were added, name and price only. The
  owner and anyone with `products.manage` edit the one list of the store (`ST098` at the limit). A tap works as a scan:
  current price, the variant question and the stock warnings are the same [Ilkin 2026-12-22, #578].
- D A product search (till and its favourites, orders, deposits, goods receipts, stocktakes) finds a name or SKU that
  holds every typed word, in any order. Capitals and Azerbaijani letters do not matter: "qiz qalasi" finds "Qız Qalası". An exact barcode still
  comes first [Ilkin 2026-12-22].
- D Offline till: with no internet, cash and terminal sales go on for at most 24 hours. Receipts stay on the device
  and are sent oldest first when it is back. Returns, Borc, kartdan karta, customer search and discount codes wait
  for the server. A late sale may take stock to −1; the owner fixes it by a count [Ilkin 2026-12-13]. Only devices the owner
  registered can sell offline, and the server, not the device, decides that a sale was made offline [Ilkin 2026-12-13, stock audit Q8]. Built after v1, not in
  v1 [Ilkin 2026-12-13, plan change].
- D Only the owner voids a till sale, with a reason, on the day it was sold (Asia/Baku calendar day: stores have no
  time-zone setting and v1 serves Azerbaijan). After that day a sale is undone only by a return. A sale held for the
  owner (`needs_owner`) moved no stock and may be voided on any day [stock audit #8; delegated 2026-12-13, S4].
  A held sale the owner approves is posted on the day of the approval: its stock leaves then, and it may be voided
  on that Baku day, not on the day it was rung up [delegated 2026-12-14, S4].
- D A hold (deposit) pick-up is a till sale at the agreed price: it makes a counter sale and its stock movement, and
  the hold is marked fulfilled and linked to it. The deposit counts toward the price and is not counted again as
  money on the pick-up day; the rest is paid by a counter payment method [stock audit #15; delegated 2026-12-13, S4].
  The pick-up receipt prints the agreed price as the line total, then the deposit paid before and the amount paid at
  pick-up. A hold agreed at price 0 is picked up with a 0.00 payment. Deposits and price changes are for till holds
  only: an online order's reservation takes neither [delegated 2026-12-14, S4].
- D Voiding a pick-up's till sale (same day, owner, with a reason, as any till sale) returns the unit to stock and
  undoes the balance payment; the hold stays fulfilled and linked to the voided sale, and the deposit is not paid
  back by the void [delegated 2026-12-13, S4].
- D A plain non-fiscal receipt is enough for the first shop; no VÖEN or address fields [decisions 2026-11-13,
  2026-11-28; the accountant confirmed].
- O For every other store, our receipt prints "Daxili satış qeydi, fiskal çek deyil" and any fiscal receipt the law
  asks for stays the store's own duty on its own cash register or POS. Interim wording until the accountant confirms
  it for platform stores [audit 2026-12-13 C1].
- D No gift certificates or store credit [decisions 2026-11-18].
- B The owner and a seller can apply `owner_discount` on a sale. A seller's sale past a limit waits for the
  owner's approval in the sales list; limit 0 = no debt; the owner reverses a mistaken debt entry [S6, delegated].
- D One discount limit per seller: price changes, line discounts and sale discounts together may lower a sale by at
  most 10% of its list total (the owner can set 0–30% per store). Above it, or when the total falls below cost, the
  owner approves on the phone. The owner has no limit; a sale below cost is flagged in the margin report [owner
  2026-12-09, board M15, merges the old price-change and discount rules, delegated 2026-12-13; line discounts Ilkin
  2026-12-22].
- D At the counter a line may carry its own discount, a percent of the line or AZN off the whole line, rounded half up
  to 1 qəpik on the line, taken before the sale discount. It is stored and printed apart from the unit price. Gift
  boxes take none (`ST097`). The limit stays per sale, so a large discount on one item can pass in a big cart; a
  seller may still lower the unit price, which is not printed as a discount [Ilkin 2026-12-22].
- D Zero-price guard at the counter (design note `docs/archive/design-notes/counter-zero-sale-guard.md`): a seller may never
  ring up a 0.00 AZN line (after its own discount) or 0.00 AZN sale total (`ST093`). The owner may do so only when `allow_zero_price_sale`
  is turned on in counter settings (off by default, `ST094`) and writes a mandatory reason note (`ST095`)
  [Ilkin 2026-12-16]. Pre-paid 0.00 hold pick-ups via `fulfil_reservation` are unchanged.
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
  the owner can write a debt off, with a reason; the write-off shows as a loss in reports (a loss report row on the
  owner, and a line taken off net profit on the money page; a reversed write-off counts in neither, #782; goods
  back on a return of a written-off sale lower that loss on the return's day, on the row of whoever wrote it off, #818) and the sale
  stays as it was. No reminders are sent (§1, no automation) [Claude, on Ilkin's yes to the persona's proposal].
- D Returns within 14 days, found by receipt or order number. Per line: quantity and reason. A broken item's reason is "faulty"
  (a defect it came with) or "damaged" (broken after the sale); neither goes back to stock (written off at cost),
  and the loss report shows the two apart so a product that keeps coming back faulty is visible [delegated 2026-12-13, stock audit follow-up]. Refund in cash from the box, on the card terminal or by kartdan karta; for an online
  order, in cash at the shop, through the courier or by kartdan karta. The delivery fee is refunded only when the whole order comes back. A
  seller's return needs the owner's approval. A return is never edited [delegated 2026-12-10, board 42]. An
  exchange where no money goes out needs no approval [Ilkin 2026-12-13, stock audit Q10].
- D The 14 days are for change of mind (unused, with the receipt or order number). A faulty item is refunded,
  repaired or exchanged under the consumer law with no 14-day limit. Engraved or personalised items and services
  are not returned for change of mind [delegated 2026-12-13].
- D A refund goes back the way the customer paid: card to card, cash to cash, kartdan karta to kartdan karta. A
  return of a debt sale first lowers the debt; only the part already paid goes back as money. A written-off debt was
  never paid: the part of the sale the owner wrote off comes off the write-off first (no money), then the debt still
  owed is lowered, then the rest goes back as money. Repayments and write-offs are matched to the customer's sales
  oldest first, a sale's own returns taken off it first. The loss drops by the written-off part on the return's day.
  Each written-off amount is taken off by returns once in all: two returns never both use the same write-off. A
  write-off or repayment can no longer be reversed once a return of the customer's debt sale counted it (posted
  after it, or read the debt after it was made, #818) or when that would move a write-off a return already used
  [#807, Claude at Ilkin's ask 2026-12-28]. A line bought with a coupon refunds what was actually paid for it
  [delegated 2026-12-13; kartdan karta and debt Ilkin 2026-12-13, persona review].
- B Built in S11 (returns list, new return, return page; links on the till receipt, the sales list and the order
  page): the rules above, a seller's return waiting for the owner, the debt leg first, cash refunds out of the till
  box, the fee with a whole-order return, a transfer back on a cancelled or refused prepaid order, a voided sale
  blocked once it has a return. Not built in v1: single parts of an opened gift box (#350), refund through the courier
  (#351), a personalised or service flag (#352) [S11].
- B Exchange (#349): a seller's waiting till return posts with no owner once a new sale by the same seller, rung up
  after it, takes at least what the return gives back, the same way; that sale settles one return and is never voided
  [Claude on delegation 2026-12-14].
