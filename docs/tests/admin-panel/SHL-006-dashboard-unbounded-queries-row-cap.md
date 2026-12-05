# SHL-006: Dashboard and metrics aggregate in the browser over unbounded queries silently capped at 1000 rows

Status: open
Severity: high
Type: performance
Area: Dashboard; store-metrics; Audit action filter
Files: artifacts/store/src/pages/admin/DashboardPage.tsx:98-138, artifacts/store/src/pages/admin/DashboardPage.tsx:212-217, artifacts/api-server/src/routes/store-metrics.ts:249-253, artifacts/store/src/pages/admin/AuditPage.tsx:193-201, supabase/config.jsonc:20

## Problem
KPIs are computed by downloading raw rows and summing them in JavaScript. PostgREST returns at
most `max_rows: 1000` (`supabase/config.jsonc:20`) without an error, so once a range has more than
1000 orders the totals are silently wrong. Several queries are unbounded or duplicated.

## Evidence
- `DashboardPage.tsx:120` — `supabase.from("orders").select("status")` — every order ever, for the
  pie chart; truncated at 1000 rows, so the "all-time" breakdown stops being all-time.
- `:110-111` and `:122-124` — the same range of orders is fetched twice (KPIs and chart).
- `:113-114` — the comparison range is a third full fetch.
- `:212-216` — `order_items ... .in("order_id", thisOrderIds)` with every order id in range: one
  UUID (37 chars) per order in the query string; a 90-day range at tens of orders/day puts
  tens of kilobytes in a GET URL.
- `store-metrics.ts:249-253` — `revenue_total` sums a `select("subtotal_azn, discount_azn")` with no
  limit — same 1000-row truncation for the control plane.
- `AuditPage.tsx:195-199` — fetches the `action` column of the whole audit log to build a dropdown
  (truncated at 1000 → missing actions).

## Impact
At "tens of sales a day", the 90-day view (and the comparison period) crosses 1000 orders: revenue,
AOV, order count and status breakdown under-report with no warning; top-products may fail on URL
length. Every dashboard visit downloads thousands of rows.

## Fix
Aggregate in Postgres: one `SECURITY INVOKER` SQL function (or an API route) returning revenue,
order count, pending, cancelled, per-day buckets, status counts and top products for
`(from, to)`; use `count: "exact", head: true` where only a count is needed. Same for
`store-metrics.ts`. For the Audit dropdown use `select distinct action` via a small RPC or a fixed list.

## Acceptance
- Seed 1500 orders in range: dashboard revenue equals `SUM(subtotal_azn - discount_azn)` from SQL.
- The dashboard issues no request whose response has more than ~100 rows.
- `/store-metrics` total matches SQL for >1000 orders.
