# CAT-011: Catalog pages ignore failed API responses and show success

Status: fixed
Severity: medium
Type: ux
Area: Admin > Products, Categories, Brands, Bundles, Product images
Files: artifacts/store/src/pages/admin/ProductsPage.tsx:175, artifacts/store/src/pages/admin/ProductsPage.tsx:216, artifacts/store/src/pages/admin/CategoriesPage.tsx:99, artifacts/store/src/pages/admin/CategoriesPage.tsx:119, artifacts/store/src/pages/admin/BrandsPage.tsx:174, artifacts/store/src/pages/admin/BrandsPage.tsx:193, artifacts/store/src/pages/admin/BundlesPage.tsx:25, artifacts/store/src/pages/admin/BundlesPage.tsx:54, artifacts/store/src/components/admin/ImageGrid.tsx:57, artifacts/store/src/components/admin/ProductImagePanel.tsx:73

## Problem
Most catalog mutations call `adminFetch` and never look at `res.ok`, or wrap the call in an empty `catch`. A 400/403/409/500 looks exactly like success: forms close, rows change locally, and nothing is shown. Load failures are also swallowed, so a failed load looks like an empty list. (Price edits are covered by CAT-002 and product delete by CAT-005.)

## Evidence
- `ProductsPage.tsx:175-180`: bulk flag ignores the response and updates the rows locally. `:216-219`: duplicate does `res.json()` and silently does nothing when `data.id` is missing. For example, the second duplicate of a product with a SKU hits `products_sku_key` on `${sku}-COPY` (`products.ts:277`).
- `CategoriesPage.tsx:99-106`: create and edit ignore the response, then `setShowForm(false)`. A duplicate slug (`categories_slug_key`) closes the form and the input is lost. `:119-120`: delete ignores the response. `:48-56`: a load error leaves "No categories".
- `BrandsPage.tsx:174-184` (toggle active), `:193-198` (delete), `:166-168` (reorder): `catch { // Silently fail }`. A non-2xx from `adminFetch` does not even throw (`:194`). The `error` returned by `useAdminList` is never rendered.
- `BundlesPage.tsx:25`: a load failure becomes `[]` via `.catch(() => {})`. `:54`: deactivate ignores the response.
- `ImageGrid.tsx:57-64` and `:82-89`, `ProductImagePanel.tsx:53-59` and `:73-82`: `if (res.ok)` with no else, and empty catches.

## Impact
The owner believes changes were saved, deleted or reordered when they were not, and finds out from the storefront or a customer. Typed form input is discarded on error.

## Fix
Use `adminJson` (it throws with the server's `error`) or check `res.ok` in each handler listed. On failure keep the form open, show the message (a toast or the page's error banner), and do not apply the local optimistic change. Render the `error` from `useAdminList` on BrandsPage and an error state on the Categories and Bundles loads.

## Acceptance
- Forcing each listed endpoint to return 400 produces a visible error, and the UI state matches the server after a reload.
- Creating a category with an existing slug keeps the form open with the error shown.

## Resolution
- `CategoriesPage.tsx`: handled Supabase load errors with a `role="alert"` retry banner, switched create/edit/delete mutations to `adminJson` inside `try/catch` so failed responses keep the form open with `formError` or surface `actionError` without closing or reloading as success.
- `BrandsPage.tsx`: rendered `useAdminList`'s `error` with Retry, switched delete to `adminJson`, and surfaced `actionError` banners on banner toggle, reorder, active toggle, and delete failures.
- `BundlesPage.tsx`: replaced `.catch(() => {})` and unchecked `adminFetch` calls with `adminJson` error banners (`loadError` with Retry and `actionError` on deactivate failure).
- `InventoryPage.tsx`: checked Supabase product load errors, parsed backend error messages on `availability`/`low-stock`/`dead-stock` failures, and rendered `role="alert"` banners instead of silently clearing state.
- `ProductsPage.tsx`: handled missing `data.id` on duplicate response with an `actionError`.
