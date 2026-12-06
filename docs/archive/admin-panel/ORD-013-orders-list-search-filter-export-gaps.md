# ORD-013: Orders list search breaks on commas/parentheses, errors render as "no orders", no date filter, export ignores search and fails silently

Status: fixed
Severity: medium
Type: ux
Area: Orders / OrdersPage
Files: artifacts/store/src/lib/queries/orders.ts:51-60, artifacts/store/src/pages/admin/OrdersPage.tsx:60-64, artifacts/store/src/pages/admin/OrdersPage.tsx:151-168, artifacts/api-server/src/routes/admin/orders.ts:19-26

## Problem
The search term is interpolated raw into a PostgREST `or(...)` filter, so input containing `,` `(` `)` produces a malformed filter. `getOrders` drops the query `error`, and the page never reads `error` from `useAdminList`, so any failure shows the empty state. The order number shown in the list (`#ABCD1234`) cannot be searched. There is no date-range filter, although the export endpoint already supports `from`/`to`. The CSV button sends only `status` (ignoring the active search), returns silently on a non-OK response and has no busy state, so repeated clicks start repeated downloads.

## Evidence
- `orders.ts (queries):52-53` `` query.or(`customer_name.ilike.${term},customer_phone.ilike.${term}`) ``; `:56` `const { data, count } = await query…` — `error` not read.
- `OrdersPage.tsx:60` destructures `rows, count, loading, …` but not `error`.
- `OrdersPage.tsx:153-156` only `status` is put in the export query; `:156` `if (!res.ok) return;`
- `admin/orders.ts:19,25-26` export accepts `from`/`to`; no UI sends them.

## Impact
Owner cannot find an order by the number a customer reads out, cannot look at "last week's orders", and gets an empty table or no file with no explanation when something fails.

## Fix
In `getOrders` throw on `error` and quote the term for PostgREST (`"%…%"` with `"` escaped) or move search to an RPC; add an id-prefix match. Render `error` in `OrdersPage`. Add `from`/`to` date inputs shared by list and export, pass `q` to the export (and filter on it server-side), show an error and disable the button while exporting.

## Acceptance
- Searching `Əliyev, Bakı` returns results or an empty state, not a filter error.
- A failed list fetch shows an error message.
- Export with an active search/date filter contains only matching orders.

## Resolution
- Updated `artifacts/store/src/lib/queries/orders.ts` (`getOrders`, `buildOrderSearchOrFilter`) to escape `%`/`_`/`\`, quote PostgREST `.or(...)` terms, match `#ABCD1234` 8-char hex ID prefixes and full UUIDs, apply `from`/`to` date bounds, and throw on Supabase `error`.
- Updated `OrdersPage.tsx` to pass `error={error} onRetry={refetch}` to `<DataTable>`, add URL-synced `from`/`to` date inputs, pass `q`/`from`/`to` to `/admin/orders/export`, disable the export button while exporting, and show `Admin.Orders.exportFailed` on failure.
- Updated `GET /admin/orders/export` in `artifacts/api-server/src/routes/admin/orders.ts` to accept `q` and page via `fetchAllPaged`.
- Tests: `artifacts/store/src/__tests__/round-b-pagination-search.test.ts`, `artifacts/store/src/__tests__/queries.test.ts`.
