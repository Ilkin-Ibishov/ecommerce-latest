# ORD-003: Order status accepts any-to-any transitions; un-cancelling or cancelling a delivered order corrupts stock

Status: fixed
Severity: high
Type: business
Area: Orders / OrderDetailPage + status API
Files: artifacts/store/src/pages/admin/OrderDetailPage.tsx:41, artifacts/store/src/pages/admin/OrderDetailPage.tsx:317-322, artifacts/api-server/src/routes/admin/orders.ts:50-70, artifacts/api-server/src/routes/admin/orders.ts:129-173

## Problem
There is no order state machine. The detail page offers every status in a `<select>` regardless of the current one, and the API only validates that the value is in the enum. `cancelled → pending/shipped/delivered` is accepted and does not re-deduct the stock that the cancel returned; `delivered → cancelled` returns goods the customer already has; `refused_at_delivery` (goods come back) never restocks unless someone later picks `cancelled`.

## Evidence
- `OrderDetailPage.tsx:41` `const ALL_STATUSES = [...]`, rendered unfiltered at `:319-321`.
- `orders.ts:52-61` — `status: z.enum([...all seven...]).optional()`; no check against `oldStatus` except the fee rule at `:130-134`.
- `orders.ts:160` restocks only for `status === "cancelled"`; no branch handles leaving `cancelled` or entering `refused_at_delivery`.
- Status history insert at `orders.ts:147-155` ignores the returned `{ error }` (supabase-js does not throw), so the `try/catch` never fires.

## Impact
Stock silently drifts from reality with ordinary clicks; delivered revenue can be "cancelled" and restocked; refused parcels stay deducted forever. Owner, online customers (oversell/undersell) and reporting are all affected.

## Fix
Define an allowed-transition map once (shared by API and UI), e.g. pending→phone_verified→courier_assigned→shipped→delivered|refused_at_delivery, cancel only before `shipped`, `cancelled` terminal. Reject other moves with 409 in `orders.ts`; render only allowed next states in the select. Decide and implement restock for `refused_at_delivery` inside the same RPC as ORD-002.

## Acceptance
- API returns 409 for `cancelled → pending` and `delivered → cancelled` (unit test on the transition map).
- The status select on a cancelled order offers no transitions.
- Moving an order to `refused_at_delivery` writes the agreed stock movement exactly once.

## Resolution
- **Commit:** `4d21821`
- **Changes:** Defined canonical order status transition maps in `artifacts/api-server/src/lib/order-status.ts` and `artifacts/store/src/lib/order-status.ts` matching `public.set_order_status` (`pending -> phone_verified | cancelled`, `phone_verified -> courier_assigned | cancelled`, `courier_assigned -> shipped | cancelled`, `shipped -> delivered | refused_at_delivery`; `delivered`, `refused_at_delivery`, `cancelled` terminal). `OrderDetailPage.tsx` now populates the status select via `getAllowedNextStatuses(order.status)`, disables the select/save controls on terminal states, and warns on any restocking status (`cancelled` / `refused_at_delivery`). `set_order_status` performs one-time restock for both `cancelled` and `refused_at_delivery` and raises `ST052` (409) on disallowed moves.
- **Tests:** `artifacts/store/src/__tests__/ord-order-status-transitions.test.ts`, `artifacts/store/src/__tests__/ord-order-detail-status.test.ts`, and `supabase/tests/order_status_transitions.test.sql`.
