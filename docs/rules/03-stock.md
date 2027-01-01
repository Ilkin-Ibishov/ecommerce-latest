# §3. Stock

Status letters and sources: `docs/business-rules.md`.

- D Every quantity change writes one immutable movement with a reason and the user. No other way [inventory-domain].
- D On-hand never goes negative, except a sale an offline till sends late (§5; the offline till comes after v1). Reservations lower *available*, not *on hand*, and live in their own table.
- D No stock document is dated in the past in v1: every movement takes the time it is posted, so no cost or old
  margin is recomputed. A goods receipt's invoice date is shown for reference only [Ilkin 2026-12-13, stock audit Q1].
- D An online order reserves its stock when it is placed; the stock leaves on hand when a courier is assigned. A
  cancel before that only releases the reservation [Ilkin 2026-12-13, stock audit Q2]. No pre-order reservations for items not in stock
  in v1 [Ilkin 2026-12-13, stock audit Q13].
- D Placing an online order always needs available stock, whatever the negative-stock setting (that setting covers
  movements only). Courier assignment takes the order's units out in one step and is refused, naming the short
  items, when on hand is short; it never takes on hand below 0. Orders placed before S4 keep the stock they already
  took out, and a cancel puts it back as before [delegated 2026-12-13, S4]. An order edit needs available stock only
  for units it adds: a variant whose quantity does not go up keeps its held units, even with on hand below the holds
  [delegated 2026-12-23, #488].
- D The counter does not check reservations (the item is in the customer's hand), only the on-hand floor. When a
  sale takes reserved units the till warns, the seller confirms and the line is marked `reservation_override`. Only
  the owner releases an order's reservation (§1) [stock audit #14, Q9; delegated 2026-12-13, S4].
- D When a write-off, a stocktake or the till takes on hand below the holds, the oldest order keeps its units. An
  order short of stock shows "Stok çatmır" on the order list and its page, and those three screens name the orders
  they leave short before the user confirms, to anyone with stock, till or order access, who still cannot open the
  orders themselves; courier assignment still refuses only on short on hand (ST070) [delegated 2026-12-21, #441, #566].
- D A counter sale short of on hand is never posted as it is [delegated 2026-12-10]. If the item has no active
  reservation, the seller may correct it once per line: "I counted, there are N", N whole, above on hand and at
  most the cart's quantity of that item. The correction is a `stocktake_correction` by the seller, posted with the
  sale in one step; the owner sees each one in the inbox that day and a weekly total per seller in the loss report.
  Otherwise (reserved units, a box, or no correction) the sale is held for the owner (`needs_owner`) and takes its
  cost at approval (#316) [stock audit #11; delegated 2026-12-13, S4].
- D Quantities are whole units in v1: no weights or lengths (kg, metres) [delegated 2026-12-13, stock audit
  follow-up]. Selling by kg, litre and metre is specced for V2 in `docs/archive/tasks/sell-by-measure.md`.
- B Stocktake counts are blind (the system quantity is not shown while counting).
- D A full stocktake shows every item nobody counted as a "0 sayılacaq" (will be set to 0) list, and the owner
  confirms that list explicitly before the stocktake is posted [Ilkin 2026-12-13, stock audit Q5].
- D Two counters may count the same item; differences must be resolved before the stocktake is confirmed. Each
  counted line keeps the time it was counted; movements after that time are added to the expected quantity, so the
  shop keeps selling while it counts [delegated 2026-12-13]. Changing a line's quantity takes its time and the
  system quantity again. Lines of one item in different zones (location) add up; lines in the same zone or with
  none, and an item that moved between its first and last count, need the owner's resolution. A stocktake takes the
  time it is posted; nobody types a posting date [delegated 2026-12-13, S4, stock audit #12].
  A zone is compared with its spaces trimmed and collapsed and without case (Azerbaijani I/ı and İ/i): "Rəf 1" and
  " rəf  1 " are one zone; the review page groups zones the same way. Each line's time and system quantity wait for
  a stock write already in progress on that item, and the review page reads them as posting does (the line counted
  last) [delegated 2026-12-14, S4].
- D A stocktake is opened as full or partial. A partial one leaves uncounted items as they are; a full one lists as
  "0 sayılacaq" every stock-tracked item with on hand other than 0 and no count line [delegated 2026-12-13, S4].
  A new count starts as partial until someone picks full. If the list changes between the owner's tick and posting
  (a sale or a receipt moved an item), posting is refused and the new list is shown for a new tick [delegated
  2026-12-13, S4]. The tick confirms each item with the quantity shown; if any quantity changed, posting is refused the
  same way [delegated 2026-12-14, S4].
- D The opening count sets the opening cost only of items that have no cost yet; 0 needs the "pulsuz" tick (§2) and is otherwise refused, never read as a cost. An
  item that already has a cost keeps it: the count takes no opening cost for it, its units come in at its own
  average, and a wrong cost is fixed on the product with a cost correction [delegated 2026-12-14, S4].
- D A customer return goes back to stock at the cost on the original sale line. A write-off uses the current weighted
  average cost [delegated 2026-12-13].
- D Write-off reasons the owner picks: damaged, lost, expired, used as a sample or gift, personal use (the owner
  takes it), shop decor. Each is a movement with that reason in the note; the loss report groups by it [delegated
  2026-12-13; personal use and decor delegated 2026-12-13, stock audit follow-up]. No "theft" reason: "lost" covers
  any unexplained loss, since a write-off cannot prove theft [delegated 2026-12-13, S4]. The quick stock edit on the
  product list asks for the same reason and may only lower stock when it writes off [delegated 2026-12-13, S4].
- D Stock control (loss) report, owner only: for a period (default this week, Monday to Sunday) and per staff member,
  till corrections, stocktake corrections down and up, write-offs by reason, voided till sales and courier items not
  returned, with units and value at the cost kept on each movement (the amount for voids and courier items)
  [stock audit #24; delegated 2026-12-13, S4]. Period totals are per kind (write-offs per reason) and kinds are not
  added together: a count that finds more is a gain, and a waived courier debt is the same goods as its "not
  returned" line. Movements with no staff member sit on an "unknown staff member" row [delegated 2026-12-13, S4].
- D Bundle stock, price and returns: see §11.
- D A cancelled or refused-at-delivery order returns its stock [`RESTOCK_STATUSES`]. Goods a courier had go back
  to stock when the shop receives them, not at the door. For an item the courier does not bring back, the courier
  owes its line price; the owner may waive it [Ilkin 2026-12-13, stock audit Q6]. This covers an order cancelled at
  `ready_for_dispatch` (or after a failed delivery attempt) and refused lines: their units are "with the courier" until a seller or the owner records them
  received (a damaged one is then written off as damaged). The owner marks the rest not returned; the courier owes
  line total × units ÷ quantity, to the qəpik, and the owner may waive it with a note. Recorded in S4, settled with
  the courier's cash in S7. A courier receives nothing into stock and writes nothing off [delegated 2026-12-13, S4].
  "With the courier" means the units courier assignment took out of on hand, whatever the item's stock tracking says
  later; an item that no longer tracks stock is not received into stock, so the owner marks it not returned or turns
  tracking back on. Units marked not returned in several steps owe the line's share for all of them together, less
  what earlier steps owe, so a whole line always owes exactly its line total [delegated 2026-12-14, S4].
- D Goods receipts add stock at the entered cost; extra costs (transport) are spread over lines by value. A confirmed
  receipt is never edited, only cancelled and re-entered. A cancel is allowed only while all its quantity is still on
  hand; otherwise the screen lists the short items and nothing changes [delegated 2026-12-13]. No partial cancel in
  v1: goods that arrived short are recorded with "Az gəldi" (received less) instead [Ilkin 2026-12-13, stock audit Q12].
  A cancel also keeps the units that active holds (online orders, deposits) need: it is refused, naming the items,
  if on hand would drop below what is held [delegated 2026-12-14, S4]. A receipt line may cost 0: it copies the
  supplier's document (a free sample on the invoice), so no "pulsuz" tick is asked there [delegated 2026-12-14, S4].
- D On a draft receipt the same product at the same cost grows its line; at another cost it makes its own line. A scan
  with no cost joins the line with no cost, or the product's only line. A seller's typed cost always makes its own line:
  joining would tell them the cost already on it. A cost above the sale price is a warning, never a refusal, and the last
  purchase cost shows only with `money.view` [Ilkin 2026-12-22, goods receipt audit].
- D Goods receipts are numbered per store and year, `GR-2026-0005`, when the draft is made; a deleted draft leaves a gap and
  older receipts keep their numbers. A reversed receipt shows its reason, who reversed it and when, and gives one new draft
  with its lines and costs, for `stock.manage`. A product (with `products.manage`) and a supplier can be created from a draft
  receipt; the invoice cost is the product's opening cost [Ilkin 2026-12-23, goods receipt audit].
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
- D An item that does not track stock (a service) may have cost 0 without the "pulsuz" tick [delegated 2026-12-13, S3].
- D "Running out" ("bitir") has one meaning: a forecast from recent sales, with an optional manual minimum per item
  on top [Ilkin 2026-12-13, stock audit Q14].
- D Labels: A4 sticker sheets on an ordinary printer; no label printer in v1 [Ilkin 2026-12-13, stock audit Q15;
  printer delegated 2026-12-13, stock audit follow-up]
- D Suppliers in v1 are a name list: a goods receipt may name one, optionally, with nothing preselected (#486). There are
  no returns to a supplier and no supplier price lists in v1 [delegated 2026-12-13, suppliers as a name list; #486; Ilkin 2026-12-23, supplier from a draft].
- D A product's page shows its purchases to `stock.view`: the newest posted receipts with its lines (supplier, receipt and
  invoice number, date, quantity), up to 5 and the total count; drafts and reversed receipts are not shown. With
  `money.view` it adds the invoice cost, the landed cost when it differs, a later cost correction, and with no receipt
  the opening cost [Ilkin 2027-01-01, #939].

## Variants

- B A variant can be archived. Archiving is refused when it is the default, is in an active gift box, or has active reservations.
- B An archived variant cannot be sold or added to orders or till lines (codes ST217–ST222).
- B A variant can be restored [#754].
