# S3 design: freeze cost

Spec: `docs/archive/tasks/s3-freeze-cost.md`. G1 approved under the owner's delegation of 2026-12-13 ("qərarları özün
ver"); the owner may veto.

## Today
- 13 database functions insert `stock_movements`. Ten of them then call `recompute_variant_cost(variant, date)`,
  which **deletes** every `stock_movement_costs` row from that date and replays the ledger. Four writers
  (`increment_stock`, `decrement_stock_safe`, `set_variant_stock_safe`, the stock part of `admin_save_product`)
  write no cost row at all. A receipt posts at its own `posting_date`, which a draft can set in the past.
- Sale lines (`counter_sale_lines`, `order_items`) hold no cost. Margin reads the projection, which the next
  replay may rewrite.
- `store_api` and an owner's token can insert, update and delete `variant_costs` and `stock_movement_costs`;
  the API overwrites `variant_costs.cost_price` when the owner edits a variant's cost.
- Extra receipt costs (`goods_receipt_costs.additional_costs`) are stored but never reach the average.

## Decision: compute cost once, when the movement is written
`AFTER INSERT` row trigger `trg_cost_stock_movement` on `stock_movements` (SECURITY DEFINER). Every writer, today's
and tomorrow's, passes through it, so no writer can skip cost and none needs editing to get it. It reads and writes
the variant's current cost state, appends one `stock_movement_costs` row and never touches an earlier one.

Rejected: one posting RPC that every writer calls. It needs the same engine plus edits to 13 functions, and a
future writer that forgets it is only caught by a guard. The trigger *is* the single door; the guard on
`stock_movements` inserts (RLS, no `INSERT` grant for `store_api`, PR #303) stays as it is.

### State on `variant_costs`
New columns: `avg_cost numeric(12,4)`, `basis_qty numeric(12,3)`, `running_qty numeric(12,3)` (the trigger cannot
read `on_hand`, because a multi-row insert has already moved it for every row), `cost_is_free boolean`.
`cost_price` stays as `round(avg_cost, 2)` for the screens that read it. Backfill: the latest projection row per
variant, else `cost_price`. `stock_movement_costs.unit_cost` and `running_avg_cost` widen to 4 decimals.

### The rules the trigger applies (c = the movement's unit cost)
| Movement | c | Average after |
|---|---|---|
| `goods_receipt` | line cost + its share of extra costs, by line value (by quantity when the receipt is all 0) | weighted; restarts at c when the basis is 0 or stock was negative |
| `opening_balance` in | `opening_cost`, else the average | weighted |
| reversal of a receipt (`return_to_supplier` on a `goods_receipt_line`) | that line's landed cost | the receipt's units removed at c; if none are left, the average before that receipt |
| any inbound movement with `correlation_id` (a void) | the original movement's c | weighted |
| `customer_return` on an order | the order line's kept cost, else the average | weighted |
| everything else | the average | unchanged; the basis follows the quantity and never goes below 0 |

After negative stock the short units keep the average they were sold at, and the next receipt restarts the
average at its cost for what is on hand (audit #21, BA ruling).

### Kept cost on sale lines
Two owner-only tables beside the lines: `counter_sale_line_costs (sale_id, line_no)` and `order_item_costs
(item_id)`, `unit_cost numeric(12,4)`. Built first as columns on the line tables; the invariant audit
(`no-cost-column-on-staff-tables`) showed that a seller's token reads those tables directly and RLS governs rows,
not columns, so the cost moved out. Read: owner (`is_admin()`) and `store_api`; write: only the trigger
`trg_sale_line_keep_cost` (SECURITY DEFINER, `AFTER INSERT` on each line table), which stores the variant's
`COALESCE(avg_cost, cost_price)` at the moment the line is written. A till line held for the owner because stock was
short (`needs_owner`, reason `on_hand`) takes the average again when the owner approves it (#316, Ilkin
2026-12-13): `post_pending_counter_sale` sets the transaction-local `inventory.reprice_parked_sale` to the sale id,
and the immutable trigger lets only that rewrite of `unit_cost` through while the sale is still `needs_owner`. A line with no variant (a box, S13) gets no row. Updates are refused
(ST062). Old lines are backfilled from their movement's cost row, else the variant's cost.

### Corrections and closing the side doors
- `correct_variant_cost(p_variant_id, p_new_cost, p_note, p_actor_id)`: owner only (API guard); sets the average
  from now on and writes `variant_cost_corrections` (old, new, note, actor). No movement (a movement's quantity can
  never be 0).
- `set_opening_cost(p_variant_id, p_cost, p_is_free)`: used at create and import; refuses a missing cost (ST060) and
  0 on a tracked variant without the free tick (ST061); refuses a variant that already has movements (use a
  correction).
- `stock_movement_costs`: update and delete refused (ST062); a deliberate replay sets
  `inventory.allow_cost_replay` the way `rebuild_on_hand` does for on-hand. `recompute_variant_cost` remains only as
  that repair tool; no writer calls it. `rebuild_on_hand` no longer replays cost.
- Revoke insert, update and delete on `variant_costs` and `stock_movement_costs` from `anon`, `authenticated` and
  `store_api`; the API goes through the two functions.
- Receipts and their cancels post at `now()`, whatever the draft's `posting_date` said.
- `verify_stock_integrity`: adds `running_qty` vs `on_hand` and checks the cache against `avg_cost`.

### API
Variant create and import call `set_opening_cost`; a variant's cost edit calls `correct_variant_cost` (owner);
a seller's receipt line cost is saved and never returned to a seller; posting a receipt opens to the seller; the
cancel answer lists every short item. OpenAPI and codegen updated.

## Build order (TDD, red in CI first)
1. pgTAP `s3_freeze_cost.test.sql` for AC 2–10 and the grants (red).
2. Migration A: columns, backfill, trigger, guards, functions, grants; writers re-created without the replay.
3. Integration tests for AC 1, 7, 8, 11 (red), then the API and spec changes.
4. Small UI: "Pulsuz" tick next to cost in the variant form; import errors name rows without cost.

## Trade-offs
- A trigger hides the cost step from someone reading a writer. Mitigation: a comment at each writer and this note.
- Backfilled old lines carry the projection's cost, which a past replay may already have rewritten; that history
  cannot be recovered, so the backfill freezes what exists today.
