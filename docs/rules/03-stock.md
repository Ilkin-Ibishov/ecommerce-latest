# §3. Stock

D decided · B built · P proposed (needs the owner's yes) · O open. `[delegated …]` = Claude decided for the owner;
counts as D, the owner may veto. Sources in brackets. Index: `docs/business-rules.md`.

- D Every quantity change writes one immutable movement with a reason and the user. No other way [inventory-domain].
- D On-hand never goes negative, except a sale an offline till sends late (§5; the offline till comes after v1). Reservations lower *available*, not *on hand*, and live in their own table.
- D No stock document is dated in the past in v1: every movement takes the time it is posted, so no cost or old
  margin is recomputed. A goods receipt's invoice date is shown for reference only [Ilkin 2026-12-13, stock audit Q1].
- D An online order reserves its stock when it is placed; the stock leaves on hand when a courier is assigned. A
  cancel before that only releases the reservation [Ilkin 2026-12-13, stock audit Q2]. No pre-order reservations for items not in stock
  in v1 [Ilkin 2026-12-13, stock audit Q13].
- B Online orders check available stock. The counter bypasses the reservation check (the item is in the customer's
  hand) but not the on-hand floor.
- D A counter sale at 0 on hand is blocked; the counter offers a one-tap "I counted, there are N" correction (a
  `stocktake_correction`) and then sells [delegated 2026-12-10].
- D Quantities are whole units in v1: no weights or lengths (kg, metres) [delegated 2026-12-13, stock audit
  follow-up].
- B Stocktake counts are blind (the system quantity is not shown while counting).
- D A full stocktake shows every item nobody counted as a "0 sayılacaq" (will be set to 0) list, and the owner
  confirms that list explicitly before the stocktake is posted [Ilkin 2026-12-13, stock audit Q5].
- D Two counters may count the same item; differences must be resolved before the stocktake is confirmed. Each
  counted line keeps the time it was counted; movements after that time are added to the expected quantity, so the
  shop keeps selling while it counts [delegated 2026-12-13].
- D A customer return goes back to stock at the cost on the original sale line. A write-off uses the current weighted
  average cost [delegated 2026-12-13].
- D Write-off reasons the owner picks: damaged, lost, expired, used as a sample or gift, personal use (the owner
  takes it), shop decor. Each is a movement with that reason in the note; the loss report groups by it [delegated
  2026-12-13; personal use and decor delegated 2026-12-13, stock audit follow-up]
- D Bundle stock, price and returns: see §11.
- D A cancelled or refused-at-delivery order returns its stock [`RESTOCK_STATUSES`]. Goods a courier had go back
  to stock when the shop receives them, not at the door. For an item the courier does not bring back, the courier
  owes its line price; the owner may waive it [Ilkin 2026-12-13, stock audit Q6].
- D Goods receipts add stock at the entered cost; extra costs (transport) are spread over lines by value. A confirmed
  receipt is never edited, only cancelled and re-entered. A cancel is allowed only while all its quantity is still on
  hand; otherwise the screen lists the short items and nothing changes [delegated 2026-12-13]. No partial cancel in
  v1: goods that arrived short are recorded with "Az gəldi" (received less) instead [Ilkin 2026-12-13, stock audit Q12].
- D Cost is computed once, when a movement is posted, and never rewritten: the weighted average is kept at 4
  decimals and shown at 2. Each sale line keeps the average at the moment it was rung up, in an owner-only record
  beside the line [delegated 2026-12-13, S3]. A till sale held for the owner because stock was short takes the
  average at the moment the owner approves it, not when it was rung up [Ilkin 2026-12-13, #316, S3].
- D Only the owner corrects a cost, with a note; the new cost counts from that moment on and nothing earlier
  changes. Each correction keeps the old and new cost, the note and the owner [delegated 2026-12-13, S3, stock audit #4].
- D After negative stock (an offline sale, §5), the units sold short keep the average they were sold at; the next
  goods receipt restarts the average at its own cost for what is on hand [delegated 2026-12-13, S3, stock audit #21].
- D Once any unit of an item on a receipt has gone out after it (sold, written off, counted down), the receipt is
  not cancelled; a wrong price is fixed with a cost correction. A voided sale and another receipt's cancel do not
  count as going out. Before that, a cancel restores the average the item
  had without the receipt, all its lines of one item together, computed once at the cancel; earlier rows are not
  rewritten [Ilkin 2026-12-13, Cin7 rule, S3].
- D A seller types a receipt's invoice cost and confirms the receipt; the seller never sees the cost again.
  Cancelling a confirmed receipt is owner only [delegated 2026-12-13, S3].
- D An item that does not track stock (a service) may have cost 0 without the "pulsuz" tick [delegated 2026-12-13, S3].
- D "Running out" ("bitir") has one meaning: a forecast from recent sales, with an optional manual minimum per item
  on top [Ilkin 2026-12-13, stock audit Q14].
- D Labels: A4 sticker sheets on an ordinary printer; no label printer in v1 [Ilkin 2026-12-13, stock audit Q15;
  printer delegated 2026-12-13, stock audit follow-up]
- D No suppliers in v1: a goods receipt names no supplier and there are no returns to a supplier. Suppliers come
  after v1 [Ilkin 2026-12-13].
