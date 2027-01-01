# §6. Money

Status letters and sources: `docs/business-rules.md`.

- B Cash close is a blind count by denomination (200 AZN down to 1 qəpik): the person counting sees the expected
  amount only after entering the count. On a difference the screen asks for a recount, then a reason. A seller's
  difference over 5 AZN needs the owner's approval. The closer picks how much stays in the box for tomorrow; the rest
  is recorded as taken out, with who took it. A closed day is not edited [delegated 2026-12-10, research: Shopify,
  Lightspeed and KORONA cash-handling guides; board 32, M13]; a sale voided after its till closed is a reversal in
  the open period, the closed one keeps its figures [owner 2026-12-28, #825]. A seller's close over 5 AZN stands at once and waits
  for the owner's approval; the box starts with the owner's first count [delegated 2026-12-14, S7].
- B Expected cash = opening amount (what was kept at the last close; the owner's first count starts the box) + cash sales + cash from couriers + debt repaid in
  cash + cash deposits + top-ups − deposits handed back − cash refunds − expenses and take-outs recorded during the day.
  Every non-sale cash movement needs a reason and a name. Cash refunds of returns leave the box (S11), expenses come with S8 [S7].
- B Courier settlement counts only delivered cash orders. Card payments on the courier's terminal are not cash. The
  owner or a seller ticks the orders whose cash was handed over and enters the amount; a shortfall stays as the
  courier's debt; an excess first pays the courier's open debt and the rest is recorded as extra (the later courier
  cash rule wins) [S7]. The courier gets a WhatsApp receipt link after a hand-over [delegated 2026-12-10; seller
  Ilkin 2026-12-13, persona review].
- B When a seller accepts the hand-over, the cash goes into the box and expected cash at once, and the hand-over shows
  "waiting for the owner" until the owner confirms it. The owner confirms, or reopens it with a reason; a reopened
  hand-over is corrected by a new entry, never edited. Proposal from the persona review, used as the default until
  Ilkin says otherwise [Ilkin agreed a seller can accept 2026-12-13; owner check proposed by Claude].
- B Expenses (#279): rent, utilities and similar; reports show net profit = gross profit − expenses. Buying stock
  is never an expense. Owner take-outs reduce cash but are not expenses [delegated 2026-12-13]. Every expense
  records whether it was paid in cash or from the bank [Ilkin 2026-12-13, money page]. Built in S8: a fixed category
  list, a note, the day spent (not after today); a cash expense names who paid it and lowers expected cash at once. A
  seller records only a cash expense dated today; the owner undoes a wrong one with a reason, never edits it
  [delegated 2026-12-14, S8]. The category list is 10 reasons: Kirayə, Kommunal, Ofis xərci, Maaş, Maaş avansı, Kuryer,
  Nəqliyyat, Reklam, Vergi, Digər; Qablaşdırma is retired (old rows keep it). A cash expense can also be recorded from
  the till (Kassa), same form and rules [Ilkin 2026-12-23, #613].
  An expense dated a day that a cash close or bank check had already counted when it was recorded does not move
  expected cash or bank again; it still counts in that day's profit [Ilkin 2026-12-24, Pul audit].
- D Non-sale cash movements are one fixed list: expense, owner take-out, top-up, deposit in, deposit refund, courier
  hand-over, cash refund, debt repayment. Expected cash uses only these [delegated 2026-12-13].
- D One cash box per store in v1; sellers share it and the close is one count. Expected cash covers everything since
  the last close, so a close after midnight still covers the day it belongs to [delegated 2026-12-13].
- D Reservation deposits are paid by a recorded method and count in that day's cash or card totals. At pick-up the
  deposit is part of the payment. A cancel before the hold date refunds it in full the way it was paid. After the
  hold date the owner decides to refund or keep it, with a reason; the reservation slip says so [delegated 2026-12-13].
- D Courier cash: extra cash handed over is recorded and marked for the owner to check, never kept silently. A
  courier whose debt passes the store's limit (default 200 AZN) gets no new cash orders until it is settled [delegated 2026-12-13].
  Built in S7: the extra amount and the courier's debt (owner write-off with a reason). Each courier settles their own orders;
  the owner sets the limit in Settings, and a courier over it gets no new order with cash to collect. Courier debt is never a customer's debt.
- D Pickup orders: at hand-over the seller records how the customer paid what was still owed, cash or card. Cash
  counts into expected cash; an order with money owed and no payment recorded cannot be marked handed over
  [delegated 2026-12-14, #346].
- D Profit on each sale uses the unit cost kept on that sale (the weighted average purchase cost at that moment), so
  every sale has a cost and none is left out [Ilkin 2026-12-13].
- B Bu gün's sales tiles use the money page's day: a till sale counts when sold, an online sale when delivered.
- B Only the owner sees the money page (sales and profit, the cash box, the bank balance and card money in transit)
  and marks card money received. A seller sees only "Close the till" and their own sales, so the blind count holds
  [money page 2026-12-13: Ilkin picked direction A, which hides the page from sellers].
- B Card money arrives 1–3 business days after the sale. Each store has one bank balance, tracked the way the till
  tracks cash. The owner enters a starting balance once and sets the bank commission rate in Settings
  [Ilkin 2026-12-13, money page].
- B Expected bank balance = starting balance + card sales (counter, courier terminal, card deposits) + kartdan karta
  received (counter, prepaid orders, debt repayments) − card and kartdan karta refunds − expenses paid from the bank −
  owner transfers out − estimated commission [Ilkin 2026-12-13, money page; card refunds and deposits added by
  Claude to match §5 and the deposit rule; kartdan karta Ilkin 2026-12-13, persona review].
- D Kartdan karta money is its own method with its own box on the money page (sum per day) and its own refund path. It
  goes into the bank balance like card sales, but it arrives at once, so it is never "in transit", and it carries no
  commission. Settings name the receiving card in words only (for example "Birbank, owner"); no card number is
  stored. If transfers land on a different account from the terminal payouts, v1 still keeps one bank balance and the
  balance check shows the gap; a second balance is a later option [Ilkin 2026-12-13, persona review; one balance by Claude].
- B Card sales show as "in transit" per day until the owner marks that day's payout received and types the amount
  that arrived; the difference from the day's card sales is recorded as commission. Opening a day lists its receipts.
  Default: the bank pays one sum per day. Open question, Ilkin does not know yet: check a bank statement for one
  transfer per day or one per payment. If it is per payment, the owner ticks the payments each transfer covers
  (several at once allowed) and types the amount; the difference is still commission, and unticked payments stay in
  transit [Ilkin 2026-12-13, money page; per-payment handling by Claude].
- B From time to time the owner types the real balance from the bank app. On a difference they pick a reason, as in
  a cash count: in transit, commission difference, unrecorded expense or unknown. Checks are kept, never edited
  [Ilkin 2026-12-13, money page]. A check becomes the base of the next expected balance [delegated 2026-12-14, S8].
- B S8 details [delegated 2026-12-14]: the page shows two numbers, expected in the bank (money that arrived: received
  payouts, kartdan karta, transfers in, less transfers out and bank expenses) and in transit (card days not received,
  less their estimated commission); expected total adds them. Card days start 5 days before the bank start; older card
  money is in the starting balance. Card taken at store pickup is card money in transit. A payout's received amount is
  0 up to the days' card money in transit. Card money recorded after its day was received (a late courier hand-over)
  is in transit again and a later payout takes it. Net profit = gross profit − expenses − commission (actual split over the days a payout covers,
  estimated on days not received). The owner also records transfers into the bank. Returns (S11) lower
  revenue; a change-of-mind unit's cost comes back off COGS, a faulty or damaged unit's cost stays a cost. Card refunds
  net off that day's card money in transit; kartdan karta refunds leave the bank at once; refunds are listed by method.
