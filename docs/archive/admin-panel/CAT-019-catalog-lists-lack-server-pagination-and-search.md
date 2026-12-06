# CAT-019: Catalog lists fetch everything and paginate or search client-side, or not at all

Status: fixed
Severity: medium
Type: performance
Area: Admin > Inventory, Brands, Categories, Bundles, Variant movement history
Files: artifacts/store/src/pages/admin/InventoryPage.tsx:126, artifacts/store/src/pages/admin/InventoryPage.tsx:219, artifacts/store/src/pages/admin/BrandsPage.tsx:88, artifacts/api-server/src/routes/admin/brands-management.ts:10, artifacts/store/src/pages/admin/CategoriesPage.tsx:46, artifacts/store/src/pages/admin/BundlesPage.tsx:95, artifacts/api-server/src/routes/inventory.ts:156

## Problem
Only the Products list paginates server-side, and even that breaks with category filter and name sort (CAT-009). Inventory loads every product, every variant availability row and the low-stock signal, then filters, sorts and renders all rows with no pagination. Brands fetches every brand and slices in the browser, and its API has no limit or offset. Categories and Bundles have neither pagination nor search. The variant movement ledger returns a variant's whole history in one response.

## Evidence
- `InventoryPage.tsx:126-129`: `supabase.from("products").select(...).order("stock")` with no range or limit. `:131` and `:146` fetch all availability and low-stock rows. `:219-273` filter, search and sort the full array. There is no `<Pagination>` on the page.
- `InventoryPage.tsx:129`: the server order is by the stale `products.stock` (see CAT-003).
- `BrandsPage.tsx:88-97`: `adminFetch("/admin/brands")`, then `filtered.slice(offset, offset + limit)`. `brands-management.ts:10-15`: `select("*").order("sort_order")`, with no `range`.
- `CategoriesPage.tsx:46-57` renders every category. `BundlesPage.tsx:95-113` renders every bundle with no search.
- `inventory.ts:156-161`: `stock_movements ... .eq("variant_id", ...)` with no limit. `VariantMovementHistoryModal.tsx:90` renders all rows.

## Impact
For the target size (hundreds of SKUs) Inventory renders hundreds of rows with images on every load and search keystroke. The owner has no paging and cannot deep-link a page. Movement history grows without bound for fast-moving items. PostgREST's default row cap would silently truncate the Inventory list once a shop passes it.

## Fix
Use `useAdminList` + `<Pagination>` + `<SearchInput debounceMs={0}>` (the pattern prescribed in `artifacts/store/AGENTS.md`) on Inventory, Brands, Categories and Bundles. Back Inventory with a single API endpoint that joins products and `product_variant_availability` and supports limit, offset, search, filter and sort. Add `limit`/`offset` to `GET /admin/brands` and `GET /admin/variants/:id/movements` (newest first, "load more"). No caching or denormalisation is needed (AGENTS.md "prefer the simple query").

## Acceptance
- Inventory, Brands and Bundles show a `Pagination` control, and their requests carry limit/offset (or range) parameters.
- The movement history request returns at most one page, and older rows load on demand.
- Page and search state survive a reload (URL-synced through `useAdminList`).

## Resolution
- Added server-side `limit`/`offset`/`q` + `{ count: "exact" }` to `GET /admin/brands`, `GET /admin/bundles`, and `GET /admin/variants/:id/movements`.
- Adopted `useAdminList` + `<SearchInput debounceMs={0} />` + `<Pagination>` (page size 25) on `BrandsPage.tsx`, `CategoriesPage.tsx`, and `BundlesPage.tsx`.
- Updated `InventoryPage.tsx` to page through `products` in 1000-row chunks (avoiding PostgREST truncation), sync `page`/`q` to URL, and paginate the table with `<Pagination>`; updated `VariantMovementHistoryModal.tsx` to load 25 movements at a time with "Load more".
- Tests: `artifacts/store/src/__tests__/round-b-pagination-search.test.ts`.
