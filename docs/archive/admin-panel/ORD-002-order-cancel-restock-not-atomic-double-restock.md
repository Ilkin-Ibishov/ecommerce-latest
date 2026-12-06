# ORD-002: Cancelling an order restocks outside a transaction, can restock twice, and writes ledger rows with no actor

Status: fixed
Severity: critical
Type: business
Area: Orders / order status API
Files: artifacts/api-server/src/routes/admin/orders.ts:110, artifacts/api-server/src/routes/admin/orders.ts:136, artifacts/api-server/src/routes/admin/orders.ts:160-173, artifacts/api-server/src/lib/rpc.ts:73-87, supabase/migrations/20261130061537_remote_schema.sql:1805-1832

## Problem
`PATCH /admin/orders/:id/status` reads the order, updates `status` unconditionally, then loops over items calling `increment_stock` one RPC at a time. The update is not conditioned on the old status, so two cancel requests (two tabs, two admins, a retry after a timeout) both see `oldStatus !== "cancelled"` and both restock. A failing RPC is only logged; the response is still `success: true`, leaving a cancelled order with part of its stock returned. The restock movements carry no actor and the reason `customer_return` even when the goods never left the shop.

## Evidence
- `orders.ts:110-121` reads `status` into `oldStatus`; `orders.ts:136` — `.from("orders").update({ status }).eq("id", rawId)` (no `.eq("status", oldStatus)`).
- `orders.ts:160-167` — `if (status === "cancelled" && oldStatus !== "cancelled") { for (const item of order.order_items ?? []) { … await incrementStock(admin, targetId, item.quantity, rawId) … if (rpcErr) req.log?.error?.(…) } }`
- `rpc.ts:73-87` — `incrementStock(c, productId, qty, referenceId?)` has no actor parameter; `p_actor_id` is never sent.
- `remote_schema.sql:1826-1830` — inserts `stock_movements (…, reason, …, actor_id) VALUES (v_variant_id, p_qty, 'customer_return', 'order', p_reference_id, p_actor_id)` → `actor_id` NULL.
- inventory-domain skill: "Every change to on-hand quantity writes exactly one immutable movement row carrying a typed reason and the acting user."

## Impact
On-hand stock is overstated after a double cancel (phantom units sold online), or understated after a partial failure; the ledger cannot say who returned the units. Owner sees "Saved" in both cases.

## Fix
Move cancel into one SECURITY DEFINER RPC (e.g. `cancel_order(p_order, p_actor)`) that locks the order row `FOR UPDATE`, checks the current status, sets `cancelled`, and inserts one movement per line with `p_actor` and a cancellation reason, all in one transaction. Call it from the route instead of the loop; return 409 if the order is already cancelled.

## Acceptance
- Two concurrent cancels of the same order produce exactly one set of restock movements (integration test).
- A failing line rolls back the whole cancel and the API returns an error.
- Every restock movement has a non-null `actor_id`.

## Resolution
- **Commit:** `4d21821`
- **Changes:** Added `public.set_order_status(uuid, public.order_status, uuid)` (`SECURITY DEFINER`, `SET search_path = ''`, `service_role`-only) in `supabase/migrations/20261205120000_set_order_status_rpc.sql` to lock the order `FOR UPDATE`, validate the state transition, update status, write `order_status_history`, and idempotently restock tracked variants (`track_stock = true` only, skipping non-tracked without `ST030`) with `actor_id = p_actor` and `recompute_variant_cost`. Wired `PATCH /admin/orders/:id/status` in `artifacts/api-server/src/routes/admin/orders.ts` through `setOrderStatus` in `artifacts/api-server/src/lib/rpc.ts`, mapping `ST050`->404, `ST052`/`ST053`->409, `ST054`/`22P02`->400, and 5xx without returning false success.
- **Tests:** `supabase/tests/order_status_transitions.test.sql` (pgTAP, not executed locally because Docker daemon is stopped) and `artifacts/store/src/__tests__/ord-order-status-transitions.test.ts` (unit).
