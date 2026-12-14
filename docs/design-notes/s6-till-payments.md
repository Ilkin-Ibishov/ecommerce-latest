# Design note: S6 till payments

Spec: `docs/tasks/s6-till-payments.md`. G1 passed under the owner's delegation (Ilkin 2026-12-13 20:55, "decide
everything yourself until v1"); every choice below is in `docs/decisions.md`, the owner may veto.

## 1. Schema (all migrations apply the same way to an empty database and to one with rows)
1. `payment_methods`: rows `card_to_card` ("Kartdan karta") and `debt` ("Borc") for every existing store; `other`
   set inactive (old sales keep it). New stores get both from `DEFAULT_PAYMENT_METHODS` (provisioning); `other` is no
   longer seeded.
2. `counter_sales`: `payment_method` check gains `card_to_card`, `debt`, `split` (the header is deprecated since the
   payments chore and now shows the single method or `split`); new `customer_id` (till customer, needed when a debt
   leg exists) and `approval_reasons text[]` (why a seller's sale waits for the owner). Both are written by the insert
   only; the header guard is unchanged, so neither can change later.
3. `counter_customers`: id, store, name, phone (digits and an optional leading +, unique per store), own `debt_limit`
   (empty = store default), who made it. Read through the API; RLS as `order_courier_events` (owner read, store_api
   in its store, store isolation, no client writes).
4. `counter_customer_debt_entries`: append-only `repayment` (amount, method cash/card/card_to_card) and `write_off`
   (amount, reason). Corrections are new rows, never edits (ST075-style trigger, own code ST088).
5. `counter_settings`: one row per store, created on the owner's first save; readers use defaults when it is
   missing (`counter_settings_effective()`): discount limit 10% (0–30), above the standard price allowed with no
   maximum, debt default 100, overdue 30 days, cap on at 1000, kartdan karta card name empty. Not on
   `site_settings`, because that table is readable by anyone.

## 2. Posting (`post_counter_sale`, latest body 20261214110100)
- The payload gains `payments` ([{method, amount}]) and `customer_id`; without `payments` the old `payment_method`
  becomes one leg of the total. Checks (ST084): methods in the four, each once, amounts ≥ 0 with two decimals, a
  0.00 leg only on a 0.00 sale, sum equal to the total. The deferred sum trigger stays as the last guard.
- The session user's role is read from `users` in the store: `admin` is the owner. For a seller the function checks,
  after the variant locks: raises (ST083, refused: the seller retypes the price); cuts + sale discount against
  `discount_limit_pct` of the list total; total against the cost of the lines (`variant_costs`); and, under the
  store's debt lock, the customer's balance after the sale against the effective limit, overdue debt, and the
  store's open debt after the sale against the cap. Any failed check parks the sale as `needs_owner` with reason
  `approval` and the list in `approval_reasons`; nothing moves and no debt counts until the owner approves.
- Lock order: sale row, variants by id, then the store's debt lock (`pg_advisory_xact_lock` on the store id), then
  cost rows through triggers. Repayments, write-offs and voids take the same debt lock, so two sellers cannot both
  pass a limit with the same headroom.
- `post_pending_counter_sale` reprices an `approval` hold at approval as it does an `on_hand` hold (#316): its stock
  leaves then. `void_counter_sale` refuses a void that would take a customer's balance below 0 (ST087).

## 3. Debt figures
`counter_customer_debts(p_store_id, p_customer_id)` (SECURITY DEFINER; reads only when `p_store_id` is the request's
store, `default_store_id()`): per customer,
debt = posted sales' debt legs dated by approval or posting, paid = repayments + write-offs, balance = debt − paid,
"owed since" = the first debt sale whose running total passes what was paid (oldest first), overdue = owed since
older than the overdue days. `counter_store_open_debt(p_store_id)` returns the store's open debt total. A limit
that applies of 0 turns debt off for that customer, for the owner too (ST091, rules §5). Computed when the page
opens; no job runs.

## 4. API
- `POST /admin/counter/sales`: `payments`, `customer_id`; a seller's `owner_discount` is now sent (it is the sale
  discount); the response carries `approval_reasons`.
- `POST /admin/counter/sales/:id/withdraw` (the seller who rang it up, `needs_owner` with reason `approval` only).
- `GET/POST /admin/counter/customers` (search by name or phone, add), `PATCH /admin/counter/customers/:id/limit`
  (owner, audited), `GET /admin/counter/customers/:id` (card), `POST /admin/counter/customers/:id/repayments`,
  `POST /admin/counter/customers/:id/write-offs` (owner), `GET /admin/counter/debts` (page).
- `GET /admin/counter/settings` (owner and seller; a seller needs the limits to warn before Complete),
  `PUT /admin/counter/settings` (owner, audited with old and new values).

## 5. Screens
Till: four method buttons plus "split"; the debt box (find or add a customer, balance and limit, a warning when the
sale will wait for the owner); seller's sale discount field. Receipt: one line per leg and the customer for debt.
New "Borclar" page (debts) and the customer card. Settings: a "Kassa" card with the limits.

## 6. Trade-offs
- Approval reuses the existing `needs_owner` hold (owner inbox, approve, void) instead of a new request table: the
  seller's screen does not wait live; the sale shows as waiting and the owner acts in the admin. A live wait and a
  WhatsApp ping can come later without a schema change.
- A raise past the store's rules is refused, not sent for approval: it is a typing mistake far more often than a
  need, and the seller fixes it at once.
- Limit 0 (default or customer) means "every seller debt needs the owner", not "debt impossible": the owner has no
  limit (rule §5), so a limit cannot stop them.
