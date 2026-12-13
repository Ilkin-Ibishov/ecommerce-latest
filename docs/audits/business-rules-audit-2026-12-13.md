# Business rules audit, 2026-12-13

An audit of `docs/business-rules.md` by a business manager and senior business analyst: every rule checked for
conflicts, vague wording and missing cases, then a gap analysis against what a real gift shop with a till, a stock
room, couriers and an online store runs into every week. **Update, same day:** the owner delegated the decisions to Claude. They are now in the bible marked
`[delegated 2026-12-13]`, with the permission list in `docs/design-notes/roles-and-permissions.md`; the owner may veto
any of them. Only the fiscal receipt for stores other than the first shop stays open (C1).

**Verdict.** The 42 decided rules are sound where they exist (stock ledger, cash close, delivery fees, returns). The
bible covers about a third of what the business needs. The missing part is mostly where money, legal duty or staff
trust meet: who may change a price, how discounts add up, what happens when an order changes after it is placed,
customer money held as deposits, customer data, and whether a non-fiscal receipt is legal. This audit lists 18 fixes
to current rules and about 45 new rules; 15 items in all are high risk.

**Sources read.** `docs/business-rules.md` (all sections), `docs/decisions.md`, the design notes
`cash-and-expenses`, `categories-and-delivery-methods`, `store-deletion-retention`, `platform-landing-signup`,
`seller-trial-tracking`, and the schema for `coupons`, `reservations`, `bundles`, `comments` and
`stock_movement_reason`. Law was checked only far enough to flag a risk, not to give legal advice.

**Risk scale.** High: can lose money, break a law, lock the owner out or cause a wrong delivery every week.
Medium: a regular dispute or a wrong number in a report. Low: an annoyance or a later release.

## 1. Conflicts inside the current rules

| # | Conflict | Risk | Proposed fix |
|---|---|---|---|
| C1 | §5 "a plain non-fiscal receipt is enough" vs Azerbaijan's rules on cash registers (NKA, e-kassa) and POS terminals; the State Tax Service lists fines for not using them. The accountant confirmed the rule for the first shop on 2026-11-13 (`docs/decisions.md`); it was never checked for other stores on the platform. | High for the platform, settled for the first shop | Ask an accountant before launch. Until then the rule reads: "Our receipt is an internal record, not a fiscal receipt. The store issues its fiscal receipt on its own NKA/POS." Show that line on the receipt screen. |
| C2 | §1 "v1 needs no scheduled jobs" vs jobs that run today: purge-due (failing daily 12-10 to 12-12), DB backup, keep-awake, billing and metrics endpoints. | Medium | "No store-facing automation in v1 (no reminders, digests or automatic cancels). Platform maintenance jobs are allowed and listed in ops docs." |
| C3 | §3 "the supplier module is gone from the design" vs the suppliers page and routes in code, the `return_to_supplier` stock reason and the cash note "supplier paid in cash". | Medium | Pick one: keep suppliers as an optional name list on receipts (no balances), or remove the page and routes. |
| C4 | §2 per-seller price-change limit (#276) and §5 seller discount limit are two rules for one thing: the seller charging less than the list price. Two limits let a seller pass under both. | High | Merge into one **discount limit**: a seller may lower a sale by at most N% of its list total, counting line price changes and sale discounts together. Above N%, the owner approves on the phone. |
| C5 | §5 "no store credit" vs reservations that take a deposit (`hold_type = deposit`, `paid_amount`). A deposit is customer money the shop holds; no rule says how it enters the cash box or what happens on release. | High | Deposit is paid by a recorded method and counts in that day's expected cash. On pick-up it is part of the payment. On release: refunded in full unless the customer was told in writing that it is kept after the hold date. |
| C6 | §5 "returns within 14 days" covers change-of-mind returns only. A faulty item has a legal claim under the consumer protection law that is not limited to the store's 14 days. | High | Split: (a) change of mind, store policy, 14 days, goods unused with receipt; (b) faulty goods, refund, repair or exchange under the law, no 14-day limit. |
| C7 | §1 courier phone hidden 24 hours after delivery vs §5 online returns "through the courier" within 14 days. | Low | The owner reassigns a return pick-up as a new task; the courier sees the phone again only for that task. |
| C8 | §6 "a shortfall stays as courier debt, an excess is not accepted". "Not accepted" does not say what happens to the extra cash in the courier's hand. | Medium | Extra cash is recorded as received, marked for the owner to check, and never silently kept or dropped. |

## 2. Rules that are vague or miss a case

| # | Rule | What is missing | Risk |
|---|---|---|---|
| V1 | §3 weighted average cost | Cost at which a customer return comes back to stock, and at which a damaged item is written off (cost at sale time is the usual choice). | Medium |
| V2 | §3 a confirmed receipt is only cancelled | Cancelling a receipt whose stock is partly sold would push on-hand below 0. Rule: cancel only the unsold quantity, or block and tell the owner. | Medium |
| V3 | §3 blind stocktake | Sales during a count. Common rule: count a shelf when it is quiet and adjust by movements after the count started. | High (stock accuracy) |
| V4 | §4 statuses | No partial delivery, partial refusal, or "returned after delivery". Refusal restocks, but a refused item may come back damaged. | High |
| V5 | §4 delivery fee | Who pays the courier when the customer refuses at the door; fee for a second attempt. | Medium |
| V6 | §4 free delivery over X | A partial return that drops the order below X. Usual rule: no charge after the fact. | Low |
| V7 | §6 expected cash | One fixed list of non-sale cash movements (expense, owner take-out, top-up, deposit in, deposit refund, courier hand-over) so the box and the profit report agree. | Medium |
| V8 | §6 seller difference over 5 AZN | What the owner does after approving: a note only, or a debt on the seller like the courier's. | Medium |
| V9 | §2 old price and discount badge | Nothing stops a made-up old price. Rule: old price must be a price the item really had (for example in the last 30 days), or the badge is hidden. | Medium (misleading-price complaints) |
| V10 | §7 limits count visible products | A downgrade to a plan with fewer products than the store shows. | Medium |

## 3. Missing rules by business area

Ranked inside each area. **H** high, **M** medium, **L** low.

### 3.1 Staff, roles and access
- **H** Permission list per role (owner, seller, courier) for every admin action: prices, discounts, returns, stock
  changes, receipts, stocktake confirm, cash close, reports, settings. The roles note is promised; this is it.
- **H** Owner phone lost or changed: how the owner gets back in. With OTP-only sign-in and one owner phone, a lost
  SIM locks the business out. Needs a platform-side recovery check.
- **M** Removing a staff member: sessions end at once, their open cash count and assigned deliveries move to the owner.
- **M** Who may see cost price and profit (usual: owner only).
- **M** What the audit log must record (price change, discount, return, write-off, stock correction, cash close, role
  change) and for how long.

### 3.2 Orders
- **H** Changing an order after it is placed (add or remove items, change address or method) and before dispatch:
  who may, how stock and fee are recomputed, whether the customer confirms again.
- **H** Item missing at phone confirmation (stock was wrong): offer a swap, remove the line, or cancel; stock gets a
  correction with a reason.
- **M** Order and receipt numbering: one sequence per store, never reused.
- **M** Price is fixed at order time; a later price change does not touch open orders.
- **M** Duplicate or test orders: owner cancels with a reason that keeps them out of reports.
- **L** Limit of open orders per phone number to stop prank orders.

### 3.3 Discounts, coupons and promotions
- **H** How discounts add up. Today four exist: coupon, bundle price, seller line price change, owner discount. Rule
  proposal: one coupon per order; coupons do not apply to bundles; owner and seller discounts apply at the counter
  only; no total goes below cost without the owner (the bible allows selling below cost, so this needs a decision).
- **H** Coupon rules (built in code, absent from the bible): percent or fixed, minimum order, total and per-customer
  uses, scope, dates, and that a cancelled order gives the use back (built, ORD-016).
- **M** Rounding: percent discounts round per line to 1 qəpik, half up; the receipt total equals the sum of lines.
- **L** Scheduled sale prices (start and end dates) instead of editing prices by hand.

### 3.4 Payments, cash and deposits
- **H** Deposits on reservations (see C5).
- **H** Refund method: a card sale is refunded to a card, never in cash, so cash cannot leave the box against card money.
- **M** One cash box per store in v1; two sellers share it, and the close is one count for the box.
- **M** Courier debt: a ceiling after which the courier gets no cash orders until it is settled.
- **L** Card terminal fee: entered once per store so profit can subtract it.

### 3.5 Delivery
- **M** Failed delivery: number of attempts, re-delivery fee, when it becomes a cancel.
- **M** Lost or damaged in delivery: who carries the loss (shop, courier, delivery partner), recorded as a write-off
  with that reason.
- **M** Delivery time promise: what the customer is told when the method's days pass.
- **L** Post orders: the tracking number is stored and shown on the order page.

### 3.6 Stock and purchasing
- **M** Write-off reasons the owner can pick (damaged, expired, lost, used as sample, gift to customer) mapped to the
  existing ledger reasons, so the loss report means something.
- **M** Return to supplier: stock out, at which cost, and whether money comes back (only if suppliers stay, C3).
- **M** Bundles: a bundle has no stock of its own; it can be sold only while every part is available; its price is
  fixed and no discount applies on top.
- **M** Low-stock level: set per variant, default empty (no alert), and the reorder page lists items at or under it.
- **L** Stocktake frequency: a reminder in the dashboard, no scheduler.

### 3.7 Returns and refunds (adds to §5)
- **H** Faulty goods versus change of mind (C6).
- **M** Items never returnable: engraved or personalised items, opened cosmetics, services (wrap, engraving).
- **M** A return of an item bought with a coupon refunds what the customer actually paid for that line.

### 3.8 Customers and their data
- **H** What customer data we keep (name, phone, address, order history), for how long, and how a customer asks for
  it to be deleted. Azerbaijan has a personal data law; this needs the same accountant or lawyer check as C1.
- **H** Messages to customers: only about their own order unless they agreed to offers. No marketing list in v1.
- **M** Product reviews: only from customers with a delivered order, approved by the owner, never edited by the shop.
- **L** Wishlist and accounts: kept while the account exists; guest data follows the retention rule.

### 3.9 Tax and receipts
- **H** Fiscal receipt (C1).
- **M** VAT: whether prices include VAT for stores that pay it; the platform shows prices as entered and gives no tax
  advice.
- **M** What a receipt must show (store name, date, lines, totals, payment method, return policy line).

### 3.10 Reports and numbers
- **M** One definition per number: revenue (charged price, after discounts, without delivery fee), gross profit, net
  profit, average order, stock value (on hand × average cost). Every report uses these.
- **M** Business day: from store opening to close in Asia/Baku time, so a sale at 23:55 and a cash close at 00:10 land
  on the same day.
- **L** Export of sales and stock to Excel for the store's accountant.

### 3.11 Platform, plans and billing
- **M** "I paid" pressed but no transfer after 3 days: the store pauses and the owner sees why.
- **M** Yearly plan cancelled early: refund or not (usual: no refund, runs to the end).
- **M** Price change for existing customers: notice period, old price kept until renewal.
- **M** Store leaves: the owner can export products, orders and customers before the 30-day purge.
- **L** One trial per phone and per business (partly built in sign-up abuse controls).

### 3.12 Multi-store and future
- **L** Kept out of v1 by decision (no branches). No action now; the data model already has `store_id` everywhere.

## 4. The 11 proposed rules, with a verdict

| # | Proposed rule | Verdict |
|---|---|---|
| 1 | Roles owner, seller, courier | Yes, with the full permission list (3.1). |
| 2 | Owner-only actions | Yes. Add: write-off above a value, receipt cancel, stocktake confirm, refund to card. |
| 3 | Courier sees only own orders; phone hidden after 24 h | Yes, with the return pick-up case (C7). |
| 4 | Category rules | Yes as written in the design note. |
| 5 | Seller price-change limit | Merge with 9 (C4). |
| 6 | Two counters per item in a stocktake | Yes, and add the rule for sales during a count (V3). |
| 7 | Unreachable customer handled by hand | Yes. Add: after 3 failed calls the order shows as "no answer" in the daily list. |
| 8 | Gift order fields only with the Gift module | Yes. |
| 9 | Seller discount limit | Merge with 5 into one discount limit (C4). |
| 10 | Expenses and net profit | Yes, with the cash movement list (V7) and owner take-outs kept out of profit. |
| 11 | Plain words in the admin | Yes. |
| O | Admin languages | AZ and RU, as proposed. |

## 5. What the owner decides first

In this order, because each one changes screens and data that the next ones build on:

1. **Fiscal receipt (C1).** Settled for the first shop. Before the first outside store, ask the accountant whether
   our receipt may stay non-fiscal with the store keeping its own fiscal duty.
2. **Roles and one discount limit (C4, 3.1).** Who may lower a price, by how much, and who approves.
3. **How discounts add up (3.3).** One coupon per order, no stacking on bundles, and whether a total may go below cost.
4. **Order changes and missing items (3.2, V4).** Edits before dispatch, partial delivery and partial refusal.
5. **Customer money and data (C5, 3.8).** Deposits on reservations, and what customer data we keep and for how long.
6. **Owner lock-out (3.1).** How an owner who lost their phone gets back in.
7. **Suppliers (C3).** Keep a simple name list or remove the module.

The rest are standard choices that Claude can settle under the owner's delegation of 2026-12-10, listed here so the
owner can veto any of them.

## 6. Not verified

- Azerbaijan tax and consumer law: only checked far enough to flag C1, C6 and 3.8. Source for C1: the State Tax
  Service page on fines for not using NKA and POS terminals (taxes.gov.az). A local accountant or lawyer must confirm.
- Coupon and reservation behaviour was read from the schema and route names, not run.
- The 21 design notes were read for rules; the multi-tenancy, refactor and hosting notes hold no business rules.
