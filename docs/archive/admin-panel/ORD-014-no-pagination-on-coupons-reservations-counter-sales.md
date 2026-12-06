# ORD-014: Coupons, reservations and counter sales have no pagination; reservations fetch the whole table, counter sales hide everything past 200

Status: fixed
Severity: medium
Type: performance
Area: Coupons, Reservations, Counter sales
Files: artifacts/store/src/pages/admin/CouponsPage.tsx:24-28, artifacts/api-server/src/routes/admin/coupons.ts:12-21, artifacts/store/src/pages/admin/ReservationsPage.tsx:43-49, artifacts/store/src/pages/admin/ReservationsPage.tsx:92-99, artifacts/api-server/src/routes/admin/reservations.ts:46-93, artifacts/store/src/pages/admin/CounterSalesPage.tsx:41-44, artifacts/api-server/src/routes/admin/counter-sales.ts:96-104

## Problem
Only OrdersPage uses `useAdminList` + `<Pagination>` with server-side `range()`. Coupons load every row with no search or paging. Reservations load the entire `reservations_view` (with nested product joins), then filter status and search in JS on the server and again on the client; the "All History" tab grows forever. Counter sales return the newest 200 rows (`.limit(200)`), with no paging, date filter or search, so older sales cannot be reached from the list at all.

API-001 holds the endpoint-level matrix; this task is the page side (the three pages must move to `useAdminList`) and should land with it.

## Evidence
- `coupons.ts:14-19` `.from("coupons").select("*").order(…)` — no range/limit; `CouponsPage.tsx:24-28` renders all.
- `reservations.ts:50-66` select with no range; `:77-90` `results.filter(...)` in JS; `ReservationsPage.tsx:92-99` filters again client-side and never sends `search` to the API.
- `counter-sales.ts:97-99` `.order("posting_date", { ascending: false }).limit(200)`; `CounterSalesPage.tsx:41` fetches once, renders all.

## Impact
Owner cannot see a counter sale from last month in the list; the reservations page gets slower every day; behaviour differs from the documented admin-list pattern (artifacts/store/AGENTS.md "Admin lists use useAdminList + DataTable, Pagination, SearchInput").

## Fix
Give each list endpoint `limit`/`offset` (or `page`) and `q`, push status/search into the Supabase query (`.eq`, `.or`/`.ilike`, `.range`, `count: "exact"`), and move the three pages onto `useAdminList` + `<DataTable>` + `<Pagination>` + `<SearchInput>`. Add a date range to counter sales.

## Acceptance
- Each endpoint returns `{ rows, count }` honouring `limit`/`offset`.
- Sale #1 is reachable from /admin/counter/sales via pagination after 300 sales.
- Reservation search hits the API, not a client-side filter.

## Resolution
- Updated `GET /admin/coupons`, `GET /admin/reservations`, `GET /admin/reservations/aged`, and `GET /admin/counter/sales` to use `parsePaginationQuery` (`limit`/`offset`/`q`), SQL filtering, `.range()`, `{ count: "exact" }`, and deterministic ordering, returning `{ items, total }`.
- Migrated `CouponsPage.tsx`, `ReservationsPage.tsx`, and `CounterSalesPage.tsx` to `useAdminList` (page size 25) + `<DataTable>` + `<Pagination>` + `<SearchInput debounceMs={0} />` (plus `from`/`to` date filters on `CounterSalesPage`).
- Tests: `artifacts/store/src/__tests__/round-b-pagination-search.test.ts`, `artifacts/store/src/__tests__/ord-cnt-wave2c-medium.test.ts`.
