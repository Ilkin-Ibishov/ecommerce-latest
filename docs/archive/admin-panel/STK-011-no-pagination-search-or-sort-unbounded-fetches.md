# STK-011: No page in purchasing & stock paginates, searches server-side or sorts; the APIs return every row ever written

Status: fixed
Severity: medium
Type: performance
Area: Receipts, suppliers, stocktakes, stocktake variance, stocktake count, reorder
Files: artifacts/store/src/pages/admin/ReceiptsPage.tsx:30, artifacts/api-server/src/routes/admin/receipts.ts:38, artifacts/api-server/src/routes/admin/receipts.ts:62, artifacts/store/src/pages/admin/SuppliersPage.tsx:43, artifacts/api-server/src/routes/admin/suppliers.ts:148, artifacts/store/src/pages/admin/StocktakesPage.tsx:31, artifacts/api-server/src/routes/admin/stocktakes.ts:31, artifacts/api-server/src/lib/stocktake-variance.ts:76, artifacts/store/src/pages/admin/StocktakeVariancePage.tsx:185, artifacts/store/src/components/admin/StocktakeRecentLines.tsx:16, artifacts/store/src/pages/admin/ReorderPage.tsx:107

## Problem
None of the list pages in this area uses the project's list primitives (`useAdminList`, `<DataTable>`, `<Pagination>`,
`<SearchInput>`, `<TableEmptyState>`, required by `artifacts/store/AGENTS.md`). The list endpoints accept no
`limit/offset`/`q` and return all rows; some also pull every child row just to compute a count. Lists grow without bound
(receipts and stocktakes are never deleted once posted), and there is no search on receipts, stocktakes, variance or reorder.

## Evidence
| Page | UI | API |
|---|---|---|
| Receipts | whole array rendered, status tabs only, no search/sort/paging (ReceiptsPage.tsx:30-47, 102-137) | `goods_receipts` with all `goods_receipt_lines (id, quantity)`, no range (receipts.ts:38-48); then `.in("line_id", allLineIds)` over every line of every receipt (receipts.ts:62-67) |
| Suppliers | client-side filter over the full list (SuppliersPage.tsx:43-54) | no range (suppliers.ts:148-151) |
| Stocktakes | whole array, status tabs only (StocktakesPage.tsx:31-48, 107-158) | `select("*, stocktake_lines(id)")` — every line id of every stocktake, only to compute `total_lines` (stocktakes.ts:31-41) |
| Variance | every counted variant in one table, no search/filter (StocktakeVariancePage.tsx:185-214) | `stock_movements` for all counted variants with **no date filter** — the full history — to test a window of minutes (stocktake-variance.ts:76-81, 115-120) |
| Count page | `lines.slice(0, 15)` — older scans cannot be reached to fix or recount (StocktakeRecentLines.tsx:16) | all lines of the stocktake |
| Reorder | all suggestions, grouped, no search (ReorderPage.tsx:107-162) | full RPC result |

- `useAdminList` exists and is used by OrdersPage, UsersPage, BrandsPage, AuditPage (lib/hooks/useAdminList.ts:104).

## Impact
After a year of trading the receipts and stocktakes lists and the variance report fetch and render everything on every
visit; the receipt list's `in(...)` filter carries one UUID per receipt line ever entered in a single URL. Owners cannot
find a receipt by supplier or number, nor a product in a 300-line count.

## Fix
Add `limit`, `offset`, `q` (receipt number / supplier name; stocktake number / title) and `count: "exact"` to
`GET /admin/receipts`, `/admin/suppliers`, `/admin/stocktakes`, computing per-row totals only for the returned page; move
the three pages onto `useAdminList` + `<DataTable>`/`<Pagination>`/`<SearchInput>`. In `computeStocktakeVariance`, filter
`stock_movements` to `created_at` between the earliest and latest line time. Count stocktake lines with
`stocktake_lines(count)`. Give the variance table a text filter and "only discrepancies" toggle; let the count page show
the counter's own lines with a "show more".

## Acceptance
- Each list endpoint returns at most `limit` rows plus a total count; the pages show page controls and a search box synced to the URL.
- The variance endpoint reads only movements inside the count window.
- Any line of a stocktake can be reached from the count page.

## Resolution
- Added `limit`/`offset`/`q` + `{ count: "exact" }` + `.range()` to `GET /admin/receipts`, `GET /admin/suppliers`, and `GET /admin/stocktakes` (with `stocktake_lines(count)`).
- Migrated `ReceiptsPage.tsx`, `SuppliersPage.tsx`, and `StocktakesPage.tsx` to `useAdminList` (page size 25) + `<SearchInput debounceMs={0} />` + `<Pagination>`.
- Bounded `computeStocktakeVariance` `stock_movements` query to the count window (`minWindowIso..maxWindowIso`), added text filter + "Only discrepancies" toggle to `StocktakeVariancePage.tsx`, added "Show more" paging to `StocktakeRecentLines.tsx`, and added `<SearchInput>` to `ReorderPage.tsx`.
- Tests: `artifacts/store/src/__tests__/round-b-pagination-search.test.ts`.
