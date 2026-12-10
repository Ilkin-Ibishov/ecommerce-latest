# Design note: cash/card accounting and expense tracking

Status: proposal, partly superseded on 2026-12-10. No code written.

> **Read `docs/business-rules.md` §6 first; where this note and the bible differ, the bible wins.** The owner's
> 2026-12-10 decisions (redesign boards 32 and M13) changed the cash close: the count is blind and by denomination,
> a difference asks for a recount and a reason, a seller can close the day (a difference over 5 AZN needs the owner's
> approval), the closer chooses what stays in the box for tomorrow and records who took the rest, and every non-sale
> cash movement is its own entry with a reason and a name (not an `owner_draw` expense). Courier cash settlement is in
> v1, not deferred. The expenses part (A) still stands as written.

## What exists today (read in code)
- `counter_sales.payment_method` (`cash|card|other`, now deprecated) and `counter_sale_payments` (sale_id, method, amount;
  immutable, supports split tender). `payment_methods` lookup table. `counter_sales.cashier_id`, `voided_at`.
- Counter UI: cash change calculator (tendered, change due). It is display only, nothing is stored about the cash drawer.
- Margin: `get_margin_report` + `MarginReportPage` give revenue, COGS (running average cost) and gross margin by variant
  and category. PR 277 stores list and charged price, so margin is real.
- Online orders: no payment method or "collected" field. Treated as pay-on-delivery by convention (not recorded).

## Gaps
1. No opening float, no counted cash, no daily close, no expected-vs-counted difference.
2. No per-method totals report (cash sales vs card sales per day, per cashier).
3. No money that leaves the till other than a sale (supplier paid in cash, owner withdrawal, refund).
4. No expenses at all, so margin stops at gross margin. Owners cannot see real profit.
5. Online orders: no record that cash was collected from the courier.

## Recommendation: two small features, expenses first
### A. Expenses and net profit (build first, ~1 PR API+DB, 1 PR UI)
- Table `expenses`: id, store_id, spent_on (date), amount numeric(12,2) > 0, category (text code), note,
  paid_from (`cash|card|bank|owner`), created_by, voided_at, void_reason. RLS tenant policies; owner-only.
  Void instead of delete (matches ledger style).
- Categories: fixed starter list (rent, utilities, salary, transport, marketing, packaging, tax, other) via i18n
  keys, no custom-category admin in MVP. Recurring: "Copy last month" button, no scheduler (AGENTS.md: no background jobs).
- Net profit report on the existing margin page: gross margin minus expenses in the period, month view default.
  Shows "no expenses entered this month" nudge so a blank month is not read as 100% profit.
- Not an expense: buying stock. Stock cost reaches profit through COGS when sold. Entering it again would double count.

### B. Daily cash close (second)
- Table `cash_closes`: store_id, business_date, opening_float, expected_cash, counted_cash, difference, card_slip_total
  (terminal report), card_difference, closed_by, note. Unique (store_id, business_date). Immutable; corrections are a new
  note, not an edit.
- expected_cash = opening_float + cash sales (counter_sale_payments, not voided) - cash expenses (`paid_from=cash`)
  - owner withdrawals. Opening float defaults to the previous close's counted cash.
- Expected card = card sales total; owner types the terminal slip total; difference shown.
- "Who received what": per-cashier cash/card totals for the day (from `cashier_id`), read only.
- Owner withdrawal and cash top-up: record as `expenses` with category `owner_draw` excluded from the profit report
  (flag), so the drawer reconciles without distorting profit.

### Deferred (not MVP)
Per-cashier shifts and handover, multiple tills, bank account balances, card acquiring fee auto-calc,
online-order cash collection, receipts upload, budgets, accounting export.

## Challenges and risks
- Value depends on owner discipline. Mitigation: everything derivable is automatic (sales, per-method totals); owner
  only types expenses (10 seconds) and one counted number per day. Quick-add with last-used category.
- Timing: card money reaches the bank later and less acquiring fee. MVP reconciles to the terminal slip, not the bank.
- Returns/voids: a voided cash sale must lower expected cash. Use `voided_at`; tested in the report query.
- Money correctness: both reports are SQL/ledger paths. Use `pro` model + auditor (docs/agent-workflow.md).
- Simple query, no caching (hundreds of SKUs, tens of sales a day).

## Selling point for the 49 AZN plan?
Competitor facts we have (competitor-analysis, 2026-12-08): dukanim.az (9.99-29.99 AZN) has on-hand counts only, no
POS/ledger/stocktake; vitrinim.az is WhatsApp-first. Neither shows cash close or expenses; not verified in their
paid admin. Expenses plus cash close plus real margin completes the "stock-heavy shop sees real profit" story, which
fits epic #263. It is a retention and upsell feature, not a reason a seller signs up alone. Test it in the #261
seller interviews ("do you know your monthly profit?") before investing in B.

## Business rules to add to docs/business-rules.md once scope is approved
(file arrives with PR 277; not duplicated here)
- Profit = gross margin (charged price minus cost) minus expenses; stock purchases are never expenses.
- Cash close is per store per day, immutable; difference is recorded, never silently corrected.
- Only the owner enters or voids expenses and closes the day; staff see their own sales totals only.
- Owner withdrawals reduce drawer cash but are not expenses.
