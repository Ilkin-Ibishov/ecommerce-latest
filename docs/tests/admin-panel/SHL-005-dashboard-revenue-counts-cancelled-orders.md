# SHL-005: Dashboard and store-metrics revenue include cancelled and refused orders

Status: fixed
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

## Resolution
- Added single-concern migrations `supabase/migrations/20261205120200_store_metrics_orders_rpc.sql` (`get_store_metrics_orders`) and `supabase/migrations/20261205120300_dashboard_summary_rpc.sql` (`get_dashboard_summary` with `p_tz text DEFAULT 'Asia/Baku'`, both `SECURITY INVOKER`, `SET search_path = public`, `EXECUTE` granted only to `service_role`) excluding `cancelled` and `refused_at_delivery` from revenue, `revenue_order_count` (AOV denominator), daily revenue chart (grouped in `p_tz`), top products, and revenue by category, while retaining all statuses in `order_count` and `cancelled_count`.
- Added `GET /admin/dashboard/summary` (`artifacts/api-server/src/routes/admin/dashboard.ts`), updated `artifacts/api-server/src/routes/store-metrics.ts` to call `get_store_metrics_orders`, and updated `DashboardPage.tsx` + `dashboard-summary.ts` (iterating local calendar dates matching `getDateRange()` and sending browser `tz`).
- Commits: `f1062f0`, `f8b948f`
- Tests: `artifacts/store/src/__tests__/dashboard-revenue.test.ts`, `artifacts/api-server/tests/admin-dashboard-summary.test.ts`, `artifacts/api-server/tests/store-metrics-endpoint.integration.test.ts`, and pgTAP `supabase/tests/dashboard_summary.test.sql` (pgTAP pending local DB stack run by coordinator).
