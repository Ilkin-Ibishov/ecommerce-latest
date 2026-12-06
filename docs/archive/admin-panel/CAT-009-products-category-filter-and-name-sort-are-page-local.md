# CAT-009: Products category filter and name sort run client-side on one page of results

Status: fixed
Severity: medium
Type: bug
Area: Admin > Products list
Files: artifacts/store/src/pages/admin/ProductsPage.tsx:99, artifacts/store/src/pages/admin/ProductsPage.tsx:106, artifacts/store/src/pages/admin/ProductsPage.tsx:143, artifacts/store/src/pages/admin/ProductsPage.tsx:151, artifacts/store/src/pages/admin/ProductsPage.tsx:236

## Problem
The list paginates server-side with `.range(offset, offset + 24)`, and the count comes from the unfiltered query. The category filter is then applied in the browser to those 25 rows only. The "Product" (name) sort also only reorders the current 25 rows, which the server sorted by `sort_order`. With a category selected, pages show a few rows or none, and the count and page total include products outside the category. Name sort is never a global A-Z order.

## Evidence
- `ProductsPage.tsx:106`: `query = query.range(offset, offset + PAGE_SIZE - 1);` is applied before any category condition.
- `ProductsPage.tsx:143-148`: `if (categoryFilter ...) results = results.filter(p => p.product_categories?.some(pc => pc.category_id === categoryFilter))`.
- `ProductsPage.tsx:140`: `setCount(total ?? 0)` uses the unfiltered count, so `totalPages` (`:236`) is wrong.
- `ProductsPage.tsx:101-104` and `:151-157`: for `name`, the server orders by `sort_order`, then the page sorts its 25 rows by the `az` title.

## Impact
The owner filters by category and sees an empty or nearly empty first page with "N products" and many pages, and concludes products are missing. Alphabetical sort gives a misleading order.

## Fix
Filter by category in the query: use an inner embed (`product_categories!inner(category_id)` plus `.eq("product_categories.category_id", cat)`), so both count and range are correct. For name sort, order server-side, either through a view or API endpoint that exposes the title, or by ordering the embedded `product_translations` with a filtered inner join on `lang_code`. Otherwise remove name sorting rather than ship a page-local sort.

## Acceptance
- With a category selected, every page except the last has 25 rows, and the count equals the number of products in that category.
- Sorting by name ascending, page 2's first title is alphabetically after page 1's last title.

## Resolution
- `ProductsPage.tsx` was previously migrated to `GET /admin/products` (server-side filtering and sorting).
- Updated `artifacts/api-server/src/routes/admin/products.ts` to push `cat` into SQL (`product_categories!inner(category_id)`) when post-processing is not needed, and to use `fetchAllPaged` when `out_of_stock`/`stock`/`name` post-processing is required so results past 1000 rows are never truncated.
- Tests: `artifacts/store/src/__tests__/cat-products-list-api.test.ts`, `artifacts/store/src/__tests__/round-b-pagination-search.test.ts`.
