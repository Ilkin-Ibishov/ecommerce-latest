# API-001: Admin list endpoints are unbounded and silently truncated at 1000 rows

Status: fixed
Severity: medium
Type: performance
Area: Admin API — every list endpoint under artifacts/api-server/src/routes/admin/
Files: supabase/config.jsonc:20, artifacts/api-server/src/routes/admin/orders.ts:17, artifacts/api-server/src/routes/admin/receipts.ts:33, artifacts/api-server/src/routes/admin/reservations.ts:46, artifacts/api-server/src/routes/admin/inventory-signals.ts:296, artifacts/api-server/src/routes/admin/counter-sales.ts:96

## Problem
Only one admin list endpoint (`GET /admin/users`) paginates and returns a total. Every other list
selects the whole table. PostgREST caps every response at `max_rows: 1000` (`supabase/config.jsonc:20`),
so once a table passes 1000 rows these endpoints return a silently truncated list. The client cannot tell,
because there is no total and no "more" flag. Several endpoints filter or sum in JavaScript after the
fetch, so their filters and totals are wrong as well.

## Evidence
Matrix of every admin GET that returns a collection (L = limit, O = offset/page, T = total count, S = ordering):

| Endpoint | File:line | L | O | T | S | Note |
|---|---|---|---|---|---|---|
| GET /admin/users | users.ts:27 | 30 | page | yes | created_at desc | OK. The order-count side query (users.ts:73-76) reads raw `orders` rows and is also capped at 1000 rows |
| GET /admin/orders/export | orders.ts:17-27 | none | none | n/a | created_at desc | CSV silently stops at 1000 orders |
| GET /admin/orders/:id/notifications | orders.ts:240-248 | none | none | no | created_at desc | per order, small |
| GET /admin/banners | banners.ts:9-12 | none | none | no | sort_order | small table |
| GET /admin/brands | brands-management.ts:10-15 | none | none | no | sort_order | small table |
| GET /admin/coupons | coupons.ts:11-16 | none | none | no | created_at desc | grows over time |
| GET /admin/bundles | bundles.ts:24-26 | none | none | no | name | small |
| GET /admin/counter/bundles | counter-lookup.ts:94-98 | none | none | no | name | small |
| GET /admin/counter/lookup | counter-lookup.ts:13 | 20 | none | no | none | OK for a picker |
| GET /admin/counter/sales | counter-sales.ts:96-99 | 200 | none | no | posting_date desc | sales older than the newest 200 cannot be reached at all |
| GET /admin/counter/flagged | counter-sales.ts:145-153 | 500 | none | no | lines: **none** | the lines query has `.limit(500)` with no `.order()`, so which 500 flagged lines appear is arbitrary |
| GET /admin/receipts | receipts.ts:33-48 | none | none | no | posting_date desc | embeds every line of every receipt, then `.in("line_id", allLineIds)` over all lines (receipts.ts:62-67); that query's error is ignored, so costs show as 0 when it fails |
| GET /admin/stocktakes | stocktakes.ts:28-31 | none | none | no | created_at desc | embeds `stocktake_lines(id)` for every stocktake only to count them |
| GET /admin/suppliers | suppliers.ts:33-38 | none | none | no | name | small |
| GET /admin/reservations | reservations.ts:46-92 | none | none | no | created_at desc | `status` and `search` filtered in JS (reservations.ts:77-90) after the capped fetch: matches past row 1000 are never found |
| GET /admin/reservations/aged | reservations.ts:96-138 | none | none | no | created_at asc | fetches all, filters in JS |
| GET /admin/inventory/signals/low-stock | inventory-signals.ts:211-226 | none | none | `count` = rows.length | RPC order | count is capped too |
| GET /admin/inventory/signals/dead-stock | inventory-signals.ts:229-269 | none | none | rows.length | RPC order | `total_dead_capital` sums only the returned rows |
| GET /admin/inventory/signals/reorder | inventory-signals.ts:272-293 | none | none | rows.length | RPC order | |
| GET /admin/inventory/signals/summary | inventory-signals.ts:168-208 | none | none | rows.length | n/a | dashboard counts computed by fetching whole RPC results |
| GET /admin/inventory/availability | inventory-signals.ts:296-311 | none | none | no | **none** | one row per variant, no order; over 1000 variants the overview is missing rows |
| GET /admin/reports/margins | margins.ts:8-37 | none | none | n/a | n/a | totals summed in JS over RPC rows; over 1000 variant rows the totals are wrong |
| GET /admin/settings | settings.ts:7-10 | none | none | n/a | key | key/value map, fine |

Not served by the API (the admin UI reads Supabase directly, e.g. `DashboardPage.tsx:110`,
`InventoryPage.tsx:127`, `CommentsPage.tsx:19`): the orders, products and comments lists. They are the
front-end audit's to check.
- Overlaps with: SHL-001, ORD-014, STK-011, CAT-019.

## Impact
Shop owner: once the shop has more than 1000 orders, the CSV export loses orders with no warning, so
accounting or a tax filing built from it is incomplete. Reservation search misses older holds. Counter
sales older than the newest 200 cannot be opened from the list. Inventory overview and margin totals
become wrong past 1000 rows. Every request also transfers the whole table.

## Fix
Add one shared query schema (`limit` 1..200 default 50, `offset` >= 0) and apply `.range()` plus
`{ count: "exact" }` to the growing lists: receipts, stocktakes, reservations (move `status`/`search`
into SQL: `.eq`/`.or(ilike)` on `reservations_view`), counter sales, coupons. Return
`{ items, total }`. Give `counter/flagged` lines and `inventory/availability` a stable `.order()`.
For `orders/export`, page through with `.range()` in a loop until a short page, or move it to an RPC
that streams. Replace the `stocktake_lines(id)` embed with `stocktake_lines(count)`.

## Acceptance
- Every list endpoint in the matrix that can exceed 1000 rows accepts `limit`/`offset` and returns `total`.
- `GET /admin/orders/export` returns every matching order when more than 1000 exist (integration test with 1001 orders).
- `GET /admin/reservations?search=` finds a reservation that is older than the newest 1000.
- `counter/flagged` and `inventory/availability` queries have an explicit `.order()`.

## Resolution
- Added shared `PaginationQuerySchema` (`limit` 1..200 default 50, `offset` >= 0, `q`), `escapeIlike`, `quotePostgrestValue`, and `fetchAllPaged` in `artifacts/api-server/src/lib/pagination.ts`.
- Added server-side `.range()` + `{ count: "exact" }` + deterministic ordering to `GET /admin/coupons`, `GET /admin/reservations` (SQL `effective_status` and `or(ilike)`), `GET /admin/reservations/aged`, `GET /admin/counter/sales`, `GET /admin/brands`, `GET /admin/bundles`, `GET /admin/receipts`, `GET /admin/suppliers`, `GET /admin/stocktakes` (`stocktake_lines(count)`), and `GET /admin/variants/:id/movements`.
- Added `fetchAllPaged` to `GET /admin/orders/export`, `GET /admin/users` (order-count side query), `GET /admin/inventory/availability` (with `.order("product_id").order("variant_id")`), and `GET /admin/products` post-processing path; added explicit `.order()` to `GET /admin/counter/flagged`.
- Tests: `artifacts/store/src/__tests__/round-b-pagination-search.test.ts`.
