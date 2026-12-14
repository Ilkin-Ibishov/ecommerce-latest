# Design note: S7 till close and courier hand-over

Spec `docs/archive/tasks/s7-till-close.md`. Rules §6. Decided by Claude under the owner's delegation (2026-12-13 20:55).
Every migration adds tables, columns or functions: the same on an empty database and on one with rows. Nothing is
backfilled: a store's cash box starts when its owner starts it, and only money after that counts.

## 1. Expected cash without timestamps
A period is "since the last close". Dating money by `created_at` loses a sale whose transaction started before a
close and committed after it. So the box keeps **cumulative totals per kind** (all time, as now visible):

| kind | sign | source |
|---|---|---|
| `sales_cash` | + | `counter_sale_payments` method cash of sales with status `posted` (a void removes it) |
| `debt_repaid_cash` | + | `counter_debt_entries` repayment method cash, minus reversals of such repayments |
| `deposits_cash` | + | `reservation_payments` method cash (new) |
| `courier_cash` | + | `courier_handovers.cash_amount`, status not `reopened` |
| `top_up` | + | `cash_movements` top_up, minus reversals |
| `owner_take_out` | − | `cash_movements` owner_take_out, minus reversals |
| `deposit_refund` | − | `cash_movements` deposit_refund, minus reversals |

Every start or close stores the totals it saw (`cash_closes.totals`). Expected now = previous kept amount +
Σ sign × (total now − total at the previous close). Money a close did not see shows in the next period, and a void
after a close lowers the next period. `cash_box_totals(store)` is the one place the list lives; S8 replaces it to
add `expense` (cash expenses) and S11 adds `cash_refund`.

## 2. Tables (RLS as `counter_debt_entries`: admin read, store isolation, writes only by functions)
- `cash_closes`: `kind` start|close, `prev_close_id` (unique; null only for the start, one start per store),
  `count_id`, `opening_amount`, `expected_amount`, `counted_amount`, `difference`, `first_difference` (the closer's first count), `kept_amount`,
  `taken_out_amount`, `taken_by`, `reason`, `totals` jsonb, `closed_by`, `closed_at`, `needs_owner`,
  `approved_by/at`, `approval_note`. Trigger: no delete; update only to fill the approval once.
- `cash_counts`: every count (`period_close_id` = the start or close that opened the period, `counts` jsonb by
  denomination, `counted_amount`, `expected_amount` at that moment, `counted_by`). Append-only.
- `cash_movements`: `kind` top_up|owner_take_out|deposit_refund|reversal, `amount` > 0, `reason`, `person_id`,
  `reservation_id` (a deposit refund only, on a released or expired hold), `reverses_id`, `actor_id`, `client_key` (unique per store). Append-only.
- `reservation_payments`: `reservation_id`, `amount`, `method` cash|card|card_to_card, `actor_id`. Append-only.
  Written by `create_reservation` and `record_reservation_payment`, which gain `p_payment_method` (default cash).
- `courier_handovers`: `courier_id`, `cash_amount`, `expected_cash`, `card_amount`, `shortfall`, `debt_paid`,
  `extra_amount`, `status` waiting_owner|confirmed|reopened, accept/confirm/reopen who and when, `reopen_reason`,
  `note`, `client_key`. Update only along waiting → confirmed, waiting|confirmed → reopened.
- `courier_handover_orders`: `order_id`, `method` cash|card, `cash_expected`, `card_amount`, `active` (unique
  active order per store; set false only by a reopen).
- `courier_debt_writeoffs`: `courier_id`, `amount`, `reason`, `actor_id`. Append-only.
- `counter_debt_entries.client_key` uuid, unique per store (#336).

## 3. Functions (SECURITY DEFINER, service_role only, `assert_row_in_store`, the user passed as `p_session_user`)
- `cash_box_totals`, `cash_box_state` (started, last close, opening, per-kind period amounts, expected).
- `start_cash_box` (owner), `record_cash_count`, `close_cash_box`, `approve_cash_close` (owner).
- `record_cash_movement` (owner or seller), `reverse_cash_movement` (owner).
- `courier_orders_to_settle(store, courier)`: delivered after the start (`order_status_history`), not in an active
  hand-over, to collect = `order_marks.to_collect` − refused value (Σ `out` units × line total ÷ line quantity,
  rounded to 2), above 0.
- `record_courier_handover`, `confirm_courier_handover` (owner), `reopen_courier_handover` (owner, reason).
- `courier_cash_debts(store)`: per courier Σ shortfall − Σ debt_paid of hand-overs not reopened − write-offs.
- `write_off_courier_debt` (owner, reason, at most the balance).
Locks: a close takes the store's cash-box advisory lock and checks `prev_close_id` is still the last close (ST128).
A hand-over locks its order rows (id order) then the courier's advisory lock. Error codes ST120–ST143 (S7 range).

## 4. API (OpenAPI first, codegen)
`GET /admin/cash/box` (seller: started, since, own counts; owner: everything), `POST /admin/cash/start`,
`POST /admin/cash/counts`, `POST /admin/cash/closes`, `GET /admin/cash/closes`, `POST /admin/cash/closes/:id/approve`,
`GET|POST /admin/cash/movements`, `POST /admin/cash/movements/:id/reverse`, `GET /admin/couriers/cash`
(couriers, debts), `GET /admin/couriers/:id/orders-to-settle`, `POST /admin/courier-handovers`,
`GET /admin/courier-handovers`, `POST /admin/courier-handovers/:id/confirm|reopen`,
`POST /admin/couriers/:id/debt-write-offs`. Reservation create and payment bodies take `payment_method`;
repayments take `client_key`. Couriers get 403 on all of these.

## 5. Screens (base parts from slice P, current shop look)
- `/admin/cash` `CashBoxPage`, owner and seller: start (owner), blind count, close, cash movement form. Only the
  owner gets the period breakdown and the waiting counts. `GET /admin/cash/people` lists owners and sellers for
  "who took the rest" and a movement's person.
- `/admin/cash/history` `CashHistoryPage`, owner only (nav `adminOnly`, `isStaffAllowedAdminPath` refuses it):
  closes (approve), movements (reverse with a reason), hand-overs (confirm, reopen with a reason), courier debts
  (write off with a reason).
- `/admin/cash/courier` `CourierHandoverPage`, owner and seller. A seller gets couriers without debt, and the
  hand-over answer without `courier_balance`, `debt_paid` and `extra_amount` (rules §6: only the owner sees money).
- Deposit create and payment take the method (cash, card, kartdan karta); a repayment sends a client key that stays
  the same on a resend and changes when the amount or method changes (#336).

## 6. Decisions (owner may veto)
- Opening amount = the last close's kept amount; no separate morning count in v1 (a gap shows at the next close).
- A seller's close over 5 AZN stands at once (the cash is already counted and taken); the owner's approval records
  that they saw it. A closed day is never reopened.
- Courier extra cash pays the courier's open debt first; only the rest is flagged (rule "extra is recorded and
  marked" wins over the older "excess is not accepted").
- A courier settles the orders S10 gave them (`orders.courier_id`) and older orders with no courier; never a pickup.

## 7. Notes for reviewers
- Two function migrations are over 200 lines (`…200600_s7_cash_box_functions.sql`, `…200800_s7_courier_handover_functions.sql`):
  each holds one concern's functions, which reference each other and share grants; splitting them adds ordering
  risk without making them easier to read.
- `cash_closes.count_id` has no foreign key: `cash_counts.period_close_id` already points at `cash_closes`, and
  the two keys made a cycle the store purge cannot delete in one pass. The function writes it from the count it read.
- A new kind of cash (S8 `expense`, S11 `cash_refund`) starts from a new table and a replaced `cash_box_totals`;
  the stored `totals` of older closes simply lack the key, which counts as 0.
- `courier_orders_to_settle` and `record_courier_handover` filter by S10's `orders.courier_id`; an order with no
  courier that is not a pickup (delivered before S10) is open to every courier.
