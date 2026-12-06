# API-004: Cancelling an order restocks every time, with no status transition rules

Status: fixed
Severity: high
Type: bug
Area: Admin API — order status
Files: artifacts/api-server/src/routes/admin/orders.ts:109-121, artifacts/api-server/src/routes/admin/orders.ts:136, artifacts/api-server/src/routes/admin/orders.ts:160-167

## Problem
`PATCH /admin/orders/:id/status` accepts any status from any status. Moving an order to `cancelled` calls
`increment_stock` once per item whenever the previous status was not `cancelled`. Moving it back to `pending`
takes nothing out of stock again. So cancelled → pending → cancelled restocks the same goods twice, and each
further round adds more. Two concurrent cancel requests both read the old status before either update, so
both restock. The read, update and restock are separate statements with no lock.

## Evidence
- `orders.ts:110-114` reads the order (no lock); `:121` `oldStatus = order.status`.
- `orders.ts:136` `update({ status }).eq("id", rawId)` has no guard on the current status (no `.eq("status", oldStatus)`).
- `orders.ts:160-167`: `if (status === "cancelled" && oldStatus !== "cancelled") for (item ...) incrementStock(...)`.
- `increment_stock` (`remote_schema.sql:1805-1832`) inserts a `customer_return` movement every time it is called.
  It has no idempotency check on `p_reference_id`.
- The `orders` table has no status-transition trigger, only `trg_orders_compute_total` and
  `trg_orders_updated_at` (`schema.snapshot.txt:3415-3416`). Cancelling a `delivered` order also restocks goods
  the customer already has.
- Restock errors are only logged (`orders.ts:164-166`), and the route still answers success.
- Overlaps with: ORD-002, ORD-003.

## Impact
On-hand stock grows above what the shop holds, so the shop sells goods it does not have and stock value
is overstated. It happens through ordinary clicks (cancel, reopen, cancel) or a double-submit.

## Fix
Move the status change and restock into one `SECURITY DEFINER` RPC (e.g. `set_order_status`) that locks
the order `FOR UPDATE`, checks an allowed-transition table (no `delivered → cancelled` without a return
flow, and no leaving `cancelled` unless stock is taken again), and restocks only if no `customer_return`
movement with `reference_id = order id` exists yet. The route calls the RPC and maps its error codes to 409.

## Acceptance
- cancelled → pending → cancelled leaves `on_hand` equal to its value after the first cancel (api-integration test).
- Two parallel `PATCH ... {status:"cancelled"}` produce exactly one restock per item.
- A disallowed transition returns 409 and changes nothing.

## Resolution
- **Commit:** `4d21821`
- **Changes:** Moved order status transitions, history insertion, and idempotent tracked-variant restock into `public.set_order_status` (`supabase/migrations/20261205120000_set_order_status_rpc.sql`), locking the order row `FOR UPDATE`, rejecting disallowed/terminal moves with `ST052` (mapped to HTTP 409 in `artifacts/api-server/src/routes/admin/orders.ts`), and checking `NOT EXISTS` on `stock_movements` (`reference_type = 'order'`, `reference_id = order_id`, `reason = 'customer_return'`) before restocking.
- **Tests:** `artifacts/store/src/__tests__/ord-order-status-transitions.test.ts` and `supabase/tests/order_status_transitions.test.sql` (live `api-integration` tier requires CI Supabase + running server).
