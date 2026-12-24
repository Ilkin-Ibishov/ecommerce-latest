# Design note: delivery v2, phase 3 (epic #515, issues #506 and #508)

Phase 3 lets a customer say how and when they get an order, and keeps the promised dates on it. The owner approved the
technical document on 2026-12-22; this note keeps what the code cannot say.

Status: done. Steps 1, 2, 4, 5 and 6 are built (#596, #607 and the phone-order PR); step 3 was dropped.

## 1. Decisions

- **One calendar, in SQL.** `compute_delivery_window`, `delivery_day_options` and the refusals in `apply_order_schedule`
  share it. The API passes the days on; the browser only formats them, so its time zone changes nothing (E-01, E-02).
- **`p_schedule jsonb`** is the last argument of the two `*_with_delivery` functions only, as `p_address` in phase 2.
  `place_order` and `place_manual_order` stay as they are. #508 asks for the slot lock inside `place_order`: it is in the
  same transaction, in the function its wrapper calls.
- **A chosen day is the promise:** `promised_from = promised_to = the day`. No third date column.
- **The slot row is locked, then the day's orders are counted.** No counter to keep in step. The slot is the last lock of a
  placement (coupon, variants, order, slot). Nothing is held while the form is open.
- **"Closed later" (E-03) is computed** in `order_marks.closed_day` on reading, not stored.
- **#506's example contradicts its rule.** The rule gives Monday to Tuesday for a Friday 16:00 order with 0-1 days; the
  acceptance criterion says Wednesday. The code follows the rule.

- **A pickup order carries the method's name as its address.** `delivery_address` stays required in the database and on
  every list and message; pickup asks the customer for no city or address (#508). `p_city` has no default, so the API
  sends it as null.
- **Every write on `/admin/delivery-schedule` answers the whole schedule** (owner only). A slot's kind (pickup or
  delivery) is fixed; closing a day also answers how many open orders chose it.

- **No settings screen and no hours, for now** (owner, 2026-12-22): the cutoff stays 15:00 and every day is a working day.
  The tables, the settings keys and the API for closed days and slots stay unused. A store with a weekly day off gets
  seven weekday checkboxes in the Delivery settings when one needs it.
- **Checkout offers the day as a plain list** of the days from the API, not a calendar, so no impossible day can be chosen.

- **On a phone order the agreed hours (#614) belong to the time answer's day.** Staff answer "when" like a customer
  (same days, same windows when switched on); hours they agreed besides go in `delivery_window` for that day. A window
  alone is not an answer. A store without methods keeps #614's free day and hours.

## 2. Limits kept on purpose

- One cutoff for pickup and delivery; a slot repeats on every working day (peak days: #509).
- A store with no delivery method is not asked for a time.
- Staff who change an order's method keep its dates; a move between pickup and delivery frees the slot's place and leaves
  the hours readable. Choosing new dates is #510.

## 3. Order of work

| Step | Contents |
|---|---|
| 1 | Database: migrations `20261223090000` to `20261223090600` |
| 2 | API: accepts `delivery_time`, not required yet; deployed by hand |
| 3 | Dropped: settings for the cutoff, weekdays, closed days, slots |
| 4 | Checkout; the dates on the customer's, admin and courier pages. Only after step 2 is live |
| 5 | Phone orders take the same answer: `useOrderDelivery` asks checkout and the phone form the same questions |
| 6 | API: a missing time answer is refused (400 `delivery_time_required`) on a store with methods |

## 4. Migrations and existing data

Every new column on `orders` is nullable without a default: old orders keep NULL, and no row is rewritten. The two new
tables start empty. A caller without `p_schedule` (the API before step 2) still places orders; the window is stored,
without an answer. Applies the same way to an empty database and to one with rows.
