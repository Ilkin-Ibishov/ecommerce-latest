# Round B Fix Notes — Pagination and Search

Branch: `claude/admin-fix-b-pagination-and-search`

## Tasks Fixed
- **API-001**: Added shared `PaginationQuerySchema` (`limit` 1..200 default 50, `offset` >= 0, `q`), `escapeIlike`, `quotePostgrestValue`, and `fetchAllPaged` in `artifacts/api-server/src/lib/pagination.ts`. Added server-side `.range()` + `{ count: "exact" }` + deterministic ordering to `GET /admin/coupons`, `GET /admin/reservations`, `GET /admin/reservations/aged`, `GET /admin/counter/sales`, `GET /admin/brands`, `GET /admin/bundles`, `GET /admin/receipts`, `GET /admin/suppliers`, `GET /admin/stocktakes` (`stocktake_lines(count)`), and `GET /admin/variants/:id/movements`. Added `fetchAllPaged` to `GET /admin/orders/export`, `GET /admin/users` (order-count side query), `GET /admin/inventory/availability`, and `GET /admin/products` post-processing path; added explicit `.order()` to `GET /admin/counter/flagged`.
- **SHL-001**: Completed per-page adoption of `useAdminList`, `<Pagination>`, `<SearchInput>`, and error/retry rendering across the remaining growing admin list pages.
- **CAT-009**: Verified `ProductsPage.tsx` already delegates to `GET /admin/products`; updated `products.ts` to push `cat` into SQL (`product_categories!inner`) when post-processing is not needed and use `fetchAllPaged` when `out_of_stock`/`stock`/`name` post-processing is required.
- **CAT-010**: Reset `reorderIds` on `rows` change in `BrandsPage.tsx`, added `<SearchInput debounceMs={0} />`, and spliced page-local order into the full brand ID list when saving order across pages.
- **CAT-019**: Migrated `BrandsPage`, `CategoriesPage`, and `BundlesPage` to `useAdminList` + `<SearchInput debounceMs={0} />` + `<Pagination>` (page size 25); updated `InventoryPage` to page `products` in 1000-row chunks and paginate the table with URL-synced `page`/`q`; updated `VariantMovementHistoryModal` to load 25 movements at a time with "Load more".
- **CAT-020**: Added `escapeIlike` + `quotePostgrestValue` and SKU + multi-locale title matching in `GET /admin/products` (`products.sku`, `product_variants.sku`, `product_translations.title`) and `InventoryPage` (`p.sku`, `p.allTitles`).
- **CAT-028**: Verified `<Fragment key={cat.id}>` was already present in `CategoriesPage.tsx`; replaced `.order("id")` with `.order("slug")` + alphabetical sort by translated title in `CategoriesPage`, `CategoryFilter`, and `ProductFormPage`.
- **ORD-013**: Escaped and quoted PostgREST `.or(...)` search terms in `orders.ts` (`buildOrderSearchOrFilter`) and `routes/admin/orders.ts`, added `#ABCD1234` 8-char hex prefix + full UUID matching, added `from`/`to` date filters, threw on Supabase `error` in `getOrders`, wired `error`/`refetch` + `from`/`to` + `q` export + export busy/error state in `OrdersPage.tsx`.
- **ORD-014**: Migrated `CouponsPage`, `ReservationsPage`, and `CounterSalesPage` to `useAdminList` (page size 25) + `<DataTable>` + `<Pagination>` + `<SearchInput debounceMs={0} />` (plus `from`/`to` date filters on `CounterSalesPage`), backed by server-side pagination/search.
- **STK-011**: Migrated `ReceiptsPage`, `SuppliersPage`, and `StocktakesPage` to `useAdminList` (page size 25) + `<SearchInput debounceMs={0} />` + `<Pagination>`; bounded `computeStocktakeVariance` `stock_movements` query to the count window; added text filter + "Only discrepancies" toggle to `StocktakeVariancePage`; added "Show more" paging to `StocktakeRecentLines`; added `<SearchInput>` to `ReorderPage`.
- **CNT-010**: Migrated `CommentsPage` to `useAdminList` (page size 25) with `.range()`, `{ count: "exact" }`, status filter (`all`/`pending`/`approved`), `<SearchInput debounceMs={0} />`, `<Pagination>`, and `bulkApproving` concurrency guard.

## Tasks Left Open
None.

## Blocked / Assumptions / Not Verified
- `pnpm test:integration` (`api-integration`) was not run locally (requires live Supabase credentials and an API server on `:5000`; runs in CI).
- `GET /admin/inventory/signals/*` and `GET /admin/reports/margins` are backed by Postgres RPCs; bounding those RPCs is outside this round's scope (no migrations were added in Round B).
- `Dashboard`, `Banners`, `Pages`, `Notifications`, and `Margins` remain unpaginated as bounded/small sets.

## Tests Added / Changed
- **Added**: `artifacts/store/src/__tests__/round-b-pagination-search.test.ts` (6 tests covering `parsePaginationQuery`, `escapeIlike`, `quotePostgrestValue`, `fetchAllPaged`, `ORD-013` `getOrders`/`buildOrderSearchOrFilter`, `API-001` list endpoints + `orders/export`, and `STK-011` `computeStocktakeVariance` window).
- **Updated mocks/expectations for new behavior**:
  - `artifacts/store/src/__tests__/queries.test.ts` (updated `getOrders` `or(...)` expectation to quoted PostgREST term).
  - `artifacts/store/src/__tests__/ord-reservations-api.test.ts` (chainable `reservations_view` mock supporting `.order().order().range()`).
  - `artifacts/store/src/__tests__/coupons-page-admin-fetch.test.ts` (allow `?limit=25&offset=0` on `/admin/coupons` URL match).
  - `artifacts/store/src/__tests__/ord-cnt-wave2c-medium.test.ts`, `stk-receipts-ui.contract.test.ts`, `stk-wave2c-medium.test.ts`, `stk-suppliers-stocktakes-ui.contract.test.ts` (added `useSearch: () => ""` to `wouter` mock; updated `SuppliersPage` search assertion for async `useAdminList` debounce).
  - `artifacts/store/src/__tests__/cat-wave2c-medium.test.ts` (preserved `buildAdminListHref`/`parseAdminListParams` in `useAdminList` mock).
- **Deleted / skipped / weakened**: None.

## Migrations Added
None.

## Command Output

### `pnpm run typecheck` (exit code 0)
```
> workspace@0.0.0 typecheck C:\Users\user\Documents\ecommerce-latest
> pnpm run typecheck:libs && pnpm -r --filter "./artifacts/**" --filter "./scripts" --if-present run typecheck

artifacts/supabase-types typecheck: Done
scripts typecheck: Done
artifacts/mockup-sandbox typecheck: Done
artifacts/api-server typecheck: Done
artifacts/store typecheck: Done
```

### `pnpm run audit:invariants` (exit code 0)
```
All invariant checks passed. (32/32 ok, 0 new)
```

### `pnpm test:unit`
- Full `pnpm test:unit` run on Windows hit tinypool worker Node heap OOM (`FATAL ERROR: Ineffective mark-compacts near heap limit` / `ERR_IPC_CHANNEL_CLOSED`) late in the run; see `5cf05df` for the same intermittent Windows worker memory issue.
- Targeted Vitest runs after final edits (exit code 0):
  - `pnpm exec vitest run --project store-unit artifacts/store/src/__tests__/stocktake-variance.test.ts`: `Test Files 1 passed (1), Tests 24 passed (24)`
  - `pnpm exec vitest run --project store-unit artifacts/store/src/__tests__/round-b-pagination-search.test.ts artifacts/store/src/__tests__/stk-stocktake-audit-guards.test.ts artifacts/store/src/__tests__/stk-api-routes-guards.test.ts`: `Test Files 3 passed (3), Tests 15 passed (15)`
  - `pnpm exec vitest run --project env-validation`: `Test Files 1 passed (1), Tests 9 passed (9)`
  - Prior full run (`task-423`) also passed `ord-reservations-api.test.ts` (6 tests), `coupons-page-admin-fetch.test.ts` (3 tests), `use-admin-list.test.ts` (3 tests), `admin-table-controls.test.ts` (6 tests).
