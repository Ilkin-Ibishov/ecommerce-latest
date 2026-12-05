# SHL-005: Dashboard and store-metrics revenue include cancelled and refused orders

Status: open
Severity: high
Type: business
Area: Dashboard KPIs; `/store-metrics` (control-plane aggregates)
Files: artifacts/store/src/pages/admin/DashboardPage.tsx:110-114, artifacts/store/src/pages/admin/DashboardPage.tsx:144-149, artifacts/store/src/pages/admin/DashboardPage.tsx:183-187, artifacts/store/src/pages/admin/DashboardPage.tsx:212-227, artifacts/api-server/src/routes/store-metrics.ts:248-265

## Problem
Revenue, average order value, the daily revenue chart, top products and revenue by category sum
every order in the range regardless of status. `order_status` includes `cancelled` and
`refused_at_delivery` (`supabase/migrations/20261130061537_remote_schema.sql:837-845`), which never
produced money. The same unfiltered sum is reported to the control plane as `revenue_total`.

## Evidence
- `DashboardPage.tsx:110-114` — range queries select `status` but never filter on it.
- `:144-145` — `revCur = thisOrders.reduce((s, o) => s + (subtotal - discount), 0)` over all statuses;
  `:148` AOV divides by all orders including cancelled.
- `:183-187` — daily chart sums the same unfiltered rows.
- `:212-216` — top products use `order_items` of *all* order ids in range.
- `store-metrics.ts:249-265` — `revenue_total` sums `subtotal_azn - discount_azn` over all orders.
- The page itself computes a cancellation rate (`:153-156`), i.e. cancelled orders are known to be in the set.

## Impact
The owner sees inflated revenue and AOV (by exactly the cancelled/refused share, which the same
screen reports can exceed 10%), wrong best-sellers, and the platform bills/monitors on inflated
numbers.

## Fix
Define revenue once: exclude `cancelled` and `refused_at_delivery` (`.not("status","in","(cancelled,refused_at_delivery)")`)
in the revenue/AOV/chart/top-product queries and in `store-metrics.ts`. Keep the unfiltered set
only for order count and cancellation rate. Better: compute these aggregates in one SQL function
(also fixes SHL-006).

## Acceptance
- With one delivered order of 100 AZN and one cancelled order of 50 AZN in range, Revenue shows
  100.00 AZN, AOV 100.00 AZN, and `/store-metrics` returns `revenue_total: "100.00"`.
- Top products exclude items of cancelled orders.
