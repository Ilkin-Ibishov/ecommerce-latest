# S6 till payments: independent audit

Verdict: **ship after fixes** (no blocker found; 3 major, 9 minor). What was fixed and what stays open (#335,
#336): `docs/archive/audits/s6-till-payments-notes.md`, section Audit.

Scope: `git diff fd558cb` (commits 7c5345d, 4596c4b, 8b29c50 plus the working tree), generated files and
`schema.snapshot.txt` excluded. Read: spec, design note, rules 05 and 06, AGENTS.md, every S6 migration, the
API routes, store-rpc/store-scope, and the till, debts, customer and settings screens. Ran `pnpm run typecheck`
(pass) and `vitest run` on `s6-till-payments`, `s6-till-panel`, `s4-counter-reservation-warning` (19/19 pass).
No database command was run; every SQL finding comes from reading the function bodies.

Checked and found sound (no finding): ST084 leg checks (sum, 0-leg only on a 0.00 sale, duplicate method,
2 decimals, "other" refused, legacy `payment_method` as one leg); ST085 customer-in-store; seller limits read
under the variant locks and debt checks under `counter_debt_lock`; lock order (debt lock always last, no
cycle with void, repayment, approval or the cost triggers); withdraw vs approve vs void (all `FOR UPDATE` on
the sale row, the loser gets ST025/ST022); held, on_hand-parked and voided sales count no debt; repayment and
write-off above the balance (ST086); void below 0 (ST087); append-only ledger (ST088); new tables have RLS,
`store_isolation` and store_api guards; writers revoked from anon/authenticated; `counter_customer_debts` and
`counter_settings_effective` return nothing for another store id; `route-guard-table.ts` matches the routes;
ST083..ST091 mapped in `db-error.ts`; the header guard keeps `customer_id`/`approval_reasons` immutable.

## Findings

### M1 (major) A mistaken repayment or write-off can never be corrected
- Where: `supabase/migrations/20261214160200_s6_counter_debt_entries.sql:9-10` (kinds `repayment`,
  `write_off`, `amount > 0`), `20261214160500_s6_counter_debt_functions.sql:98-143`;
  design note §1.4 ("Corrections are new rows, never edits").
- What: both entry kinds only lower the balance, rows are append-only (ST088), and there is no reversing kind.
  The design note promises correction by a new row, but no row can raise a balance back. A write-off also
  blocks voiding the sale (ST087 counts it as "paid").
- Scenario: a seller types 50 instead of 5 for a cash repayment. The customer's debt drops by 45 for good, the
  till's expected cash (S7) will be 45 short, and the only way to restore the debt is a fake debt sale (fake
  revenue and stock out). An owner's write-off by mistake is equally permanent, and the debt sale can then no
  longer be voided.
- Fix: add an owner-only reversing entry (for example `kind = 'reversal'` with `reverses_id` pointing at the
  entry, same amount, reason required, each entry reversible once), count it as negative paid in
  `counter_customer_debts`, take the debt lock. Or drop the claim from the design note and record the owner's
  decision that entries are final.

### M2 (major) A seller can withdraw a held sale only from the till's one-off message
- Where: `artifacts/store/src/pages/admin/CounterSalesPage.tsx:254` (the actions column, Approve/Void, exists
  only for the owner); `useCounterSale.ts:49-51` (the next Complete clears the outcome that holds the withdraw
  button).
- What: spec AC 20/22 and rules §5 say the seller who rang the sale up may withdraw it while it waits. The
  API (`POST /admin/counter/sales/:id/withdraw`, seller) and the DB allow it, but the only UI entry point is the
  status line under Complete. It is gone after the next sale, a reload or a page change, and the seller's sales
  list (which does show the held status and reasons) has no withdraw button.
- Scenario: a seller's sale is held for `discount_limit`; the seller serves the next customer; the held sale
  now stays in the owner's inbox until the owner acts, and the seller has no way to take it back.
- Fix: in `CounterSalesPage`, for a non-owner row with `status = 'needs_owner'` and
  `needs_owner_reason = 'approval'` (the list is already the seller's own sales), show a "Withdraw" action
  calling the withdraw route, with the same ST025/ST016 handling.

### M3 (major) Approving a held debt sale skips the "limit 0" rule and the debt lock
- Where: `supabase/migrations/20261214160700_s6_pending_and_void_debt.sql:91-150`
  (`post_pending_counter_sale`).
- What: the debt of an `approval` hold starts to count at approval, but approval neither takes
  `counter_debt_lock` nor re-checks ST091. Rules §5 and spec AC 7 say a limit of 0 means no debt at all,
  "the owner's too". The missing lock also lets approval add debt between a seller sale's limit read and its
  commit, so the seller's sale can pass on headroom that the approval used (the design note says every
  balance change takes the lock).
- Scenario: a seller's debt sale for customer X is held (`debt_limit`). The owner then sets X's limit to 0 to
  stop all debt for X, and later clicks Approve on the waiting sale in the inbox: the debt posts and X owes
  money with debt turned off. No error is shown.
- Fix: in `post_pending_counter_sale`, when the sale has a debt leg, take `counter_debt_lock(default_store_id())`
  after the variant locks and raise ST091 when the customer's `effective_limit` is 0 (map ST091 in
  `CounterSalesPage.act`).

### m1 (minor) A till count is dropped for a sale held for approval, so it may never be approvable
- Where: `20261214160600_s6_post_counter_sale_payments.sql:245-249` returns before the correction block
  (lines 250-270); the count is not stored anywhere (`counter_sale_lines` has no column for it).
- What: for an `on_hand` park the correction is dropped only when the sale is still short after it. For an
  `approval` hold it is always dropped, so a sale that the seller's count would have made postable fails at
  approval with ST001 in a store that does not allow negative stock.
- Scenario: on hand 0, the seller counts 2 and sells 2 at a 15% discount: held for `discount_limit`. The owner
  presses Approve and gets "out of stock"; the seller's count is lost and the owner must run a stocktake first.
- Fix: write the correction movements before parking an approval hold (they do not depend on the owner's
  decision), or store the counted quantity on the line and apply it in `post_pending_counter_sale`.

### m2 (minor) The customer card shows a seller other cashiers' sales
- Where: `artifacts/api-server/src/routes/admin/counter-customers.ts:67-69`.
- What: for a seller, the card lists every sale of the customer (number, date, total, legs, status) from all
  cashiers, while `GET /admin/counter/sales` and `/sales/:id` follow rules §6 (a seller sees only their own).
  The receipt links on the card then 404 for those sales. Spec AC 15 says sellers see the card's debt sales,
  so this is a spec/rules conflict rather than a pure bug.
- Fix: either filter by `cashier_id` for a non-owner (and say so on the card), or record the owner's decision
  that debt sales on the card are visible to every seller and hide the receipt link for others' sales.

### m3 (minor) Choosing a debt customer and then switching to cash links the cash sale to that customer
- Where: `useTillPayment.ts` (customer kept when the choice changes), `CounterPage.tsx:54`
  (`customerId: till.customer?.customer_id` sent whatever the choice), `ReceiptBody.tsx:159`.
- Scenario: the seller picks Borc, selects a customer, then switches to Cash. The sale is saved with
  `customer_id`, appears on that customer's card, and the printed receipt shows "debt customer: name, phone"
  on a cash sale.
- Fix: send `customer_id` only when `till.needsCustomer`, and print the customer line only when a `debt` leg
  exists.

### m4 (minor) Withdraw overwrites the cart the seller is ringing now
- Where: `CounterPage.tsx:63` (`onWithdrawn: (sent) => setLines(sent)`), `useCounterSale.ts:148-157`.
- Scenario: a sale is held; the message with "Withdraw" stays visible while the seller scans the next
  customer's items; pressing Withdraw replaces that new cart with the held sale's lines without a prompt.
- Fix: if the cart is not empty, ask before replacing it (or offer "add back" vs "replace"), or hide the
  button once a new line is added.

### m5 (minor) The till does not warn about the store cap, and the owner gets no warning at all
- Where: `DebtCustomerBox.tsx:54` (`warn = !isOwner && (overLimit || overdue)`).
- What: spec AC 21 says the debt box shows whether the sale will need the owner; a seller's sale over the
  store cap (`debt_cap`) gets no warning. Rules §5 (cap) say the owner "sees a warning" when going over; the
  owner sees none for limit, overdue or cap.
- Fix: return `open_debt`/cap with the customer search (or read `/admin/counter/debts` once) and warn for the
  cap; show the same warnings to the owner as information.

### m6 (minor) A seller's price cut on a bundle line is counted although the bundle price cancels it
- Where: `20261214160600_s6_post_counter_sale_payments.sql:163-173` vs `lib/counter-pricing/src/index.ts:84-88`.
- What: the bundle discount is `setTotal(charged prices) - bundle_price`, so a lower charged price on a tagged
  line only shrinks the bundle discount; the net total is the bundle price either way. `v_cuts` still adds
  `list - charged` for that line.
- Scenario: bundle A (15) + B (10) at 20; the seller types 12 for A. The customer pays 20 as before, but
  `v_cuts` = 3 = 12% of 25 > 10%, so the sale is held for `discount_limit`.
- Fix: measure the seller's cut as `max(0, list total after bundle discount at list prices - total)`, or
  ignore charged-price cuts on lines whose bundle set is complete.

### m7 (minor) One person can be several till customers, so the per-customer limit and overdue rule are easy to step around
- Where: `counter-customers.ts:16` (`normalisePhone` only strips spaces and punctuation).
- What: `+994501112233` and `0501112233` are different customers; a seller (who may add customers) can give
  an overdue customer a fresh 100 AZN limit by adding them again with the other prefix. Only the store cap
  still holds.
- Fix: canonicalise Azerbaijani numbers (leading `0` or `994` to `+994`) before insert and search; optionally
  refuse a second customer with the same normalised number.

### m8 (minor) Repayments have no idempotency key
- Where: `CustomerDebtActions.tsx:34-48`, `counter-customers.ts:116-141`.
- Scenario: the repayment response is lost (network drop) after the row is written; the seller presses Save
  again and the repayment is recorded twice (if the balance allows). With M1 there is no way to undo it.
- Fix: send a client-generated id and make `record_counter_debt_entry` return the existing row for a known id,
  as `post_counter_sale` does.

### m9 (minor) The owner's flagged list does not show why a sale waits
- Where: `counter-sales.ts:229` (flagged select has no `approval_reasons`); `CounterSalesPage.tsx` reads
  `s.approval_reasons` for both tabs.
- What: the reasons show on the "all" tab but not on the flagged tab, which is where the owner approves.
- Fix: add `approval_reasons` (and the cashier) to the flagged `counter_sales` select.

### Docs (minor, no code change)
- Design note §6 (line 70) says limit 0 means "every seller debt needs the owner, not debt impossible"; §3,
  the code (ST091), spec AC 7 and rules §5 say debt is refused for everyone. Fix the note.
- Design note §3 (line 41) calls `counter_customer_debts` SECURITY DEFINER; it is an invoker SQL function
  (granted to service_role only, so harmless). Fix the note.
- Design note §1.4 claims corrections by new rows (see M1).

## Notes (not defects)
- A seller can record a repayment without receiving money and so free headroom under a limit or the cap; this
  is by design (sellers take repayments) and is caught only by the till close (S7).
- `counter_settings_effective` and the debt readers fail open (all NULL) when `default_store_id()` is NULL, but
  `post_counter_sale` cannot insert a sale then (no store), so it is not reachable.
- `withdraw_counter_sale` is granted to `store_api` like `post_counter_sale`/`void_counter_sale`;
  `record_counter_debt_entry` is not. Consistent enough, noted only.
