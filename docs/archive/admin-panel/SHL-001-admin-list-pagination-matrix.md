# SHL-001: Admin list pages: pagination, search, filter, sort and state matrix

Status: fixed
Severity: high
Type: defect
Area: all admin list pages (`artifacts/store/src/pages/admin/*`)
Files: artifacts/store/src/lib/hooks/useAdminList.ts:148-170, artifacts/store/src/components/admin/Pagination.tsx:18-67, artifacts/store/src/pages/admin/ProductsPage.tsx:106-158, artifacts/store/src/pages/admin/BrandsPage.tsx:87-97, artifacts/store/src/pages/admin/InventoryPage.tsx:126-129

## Problem
Only 5 of the ~20 list screens have any pagination, and only 3 page on the server correctly
(Orders, Users, Audit). Two "paginated" screens are broken (Products filters/sorts after the
range; Brands fetches everything and slices in the browser). Every other list fetches the whole
table, and the Supabase-direct ones are silently capped at PostgREST `max_rows: 1000`
(`supabase/config.jsonc:20`). Almost no list renders an error state.

## Evidence
Legend: **S** = server-side, **C** = client-side over a full fetch, **—** = none.
"Error" = whether a failed load is shown to the user.

| Page (route) | Data source | Pagination | Search | Filter | Sort | Loading | Empty | Error |
|---|---|---|---|---|---|---|---|---|
| Dashboard (`/admin`) | 9 Supabase queries + 1 API (`DashboardPage.tsx:98-138`) | n/a (top-5/top-10 lists) | — | date preset, not in URL (`:66`) | — | skeletons | yes | **no** — query errors ignored (SHL-004) |
| Orders (`/admin/orders`) | Supabase `getOrders` `.range()` + `count: exact` (`lib/queries/orders.ts:46-58`) | **S** via `useAdminList` + `<Pagination>`, URL `page/q/status` | **S** `ilike` name/phone | status tabs (URL), via key-remount (`OrdersPage.tsx:105-109`) | — (fixed `created_at desc`) | no indicator (SHL-011) | `TableEmptyState` | **no** — `getOrders` drops `error`; hook `error` never read |
| Users (`/admin/users`) | API `/admin/users?page=` (server pageSize 30, `api users.ts:44-51`) | **S** | **S** `q` | role select, **does not refetch** (SHL-003) | — | no indicator | yes | **no** — hook `error` never read |
| Audit (`/admin/audit`) | Supabase `.range()` (`AuditPage.tsx:102-116`) | **S** | — | action/date, local state only, lost on reload (`:187-216`) | — | no indicator | yes | **no** — fetcher drops `error` |
| Brands (`/admin/brands`) | API `/admin/brands` full list | **C** — fetch all, `slice()` (`BrandsPage.tsx:87-97`) | **C** | — | manual reorder | no indicator | yes | **no**; refresh after mutation broken (SHL-003) |
| Products (`/admin/products`) | Supabase `.range()` (`ProductsPage.tsx:94-106`) | **S, but wrong**: category filter applied *after* the page window (`:144-148`) → short/empty pages and a total that ignores the filter | **S** `ilike search_text` | flag (S), category (**C, per page only**) | price/stock/sort_order S; name **sorted within the current page only** (`:151-158`) | yes | yes | **no** (`error` only used to retry without a join, `:123`) |
| Inventory (`/admin/inventory`) | Supabase all `products`, no range (`InventoryPage.tsx:126-129`) + API availability | **—** (all rows, capped at 1000) | **C** `SearchInput` | **C** tabs; `?filter=` read once from `window.location` (`:86-88`) | **C** `SortableHeader` | yes | yes | yes (`loadError`) |
| Categories (`/admin/categories`) | Supabase all roots (`CategoriesPage.tsx:47-55`) | — | — | — | `id` | text | yes | **no** |
| Comments (`/admin/comments`) | Supabase all comments, no range (`CommentsPage.tsx:19-22`) | — | — | pending/approved split | `created_at desc` | text | yes | **no** |
| Coupons (`/admin/coupons`) | API all (`api coupons.ts:11-17`) | — | — | — | — | none found | yes | **no** |
| Banners (`/admin/banners`) | Supabase all (`BannersPage.tsx:42`) | — | — | — | `sort_order` | text | yes | modal errors only |
| Bundles (`/admin/bundles`) | API all (`BundlesPage.tsx:25`) | — | — | — | name | none | none found | **no** — `.catch(() => {})` |
| Pages (`/admin/pages`) | API all (`PagesPage.tsx:44`) | — | — | — | sort_order | text | yes | yes (toast; only list page that uses one) |
| Receipts (`/admin/receipts`) | API all (`api receipts.ts:33-97`) | — | — | status (S) | `posting_date desc` | text | yes | **no**; **always empty** (SHL-002) |
| Stocktakes (`/admin/stocktakes`) | API all | — | — | status (S) | `created_at desc` | text | yes | **no** (catch → empty) |
| Suppliers (`/admin/suppliers`) | API all | — | **C** | active flag (C) | name | text | yes | **no**; **always empty** (SHL-002) |
| Reservations (`/admin/reservations`) | API all; server supports `search` but page never sends it (`ReservationsPage.tsx:45`) | — | **C** (hardcoded English placeholder `:148`) | tabs | `created_at desc` | yes | yes | `alert()` on actions; load errors swallowed (`:48`) |
| Counter sales (`/admin/counter/sales`) | API, server `.limit(200)` with no "more" indication (`api counter-sales.ts:99`) | — (silent truncation) | — | — | `posting_date desc` | none found | not verified | **no** — `.catch(() => {})` (`CounterSalesPage.tsx:42-43`) |
| Reorder (`/admin/inventory/reorder`) | API all | — | — | — | server | yes | yes | yes (English fallback `"Failed to load"`, `ReorderPage.tsx:39`) |
| Margins (`/admin/margins`) | API | — | — | date + category | server | text | yes | **no**; **always empty** (SHL-002) |
| Notifications (`/admin/notifications`) | API | n/a | — | — | — | yes | yes | yes |

Detail/form pages (OrderDetail, ProductForm, ReceiptDetail, StocktakeCount, StocktakeVariance,
PageEditor, Settings, Counter, CounterReceipt, AdminSetup) are not lists and are omitted.

`Pagination.tsx` itself: renders nothing for `totalPages <= 1` (`:21`), computes its 7-page window
correctly, but never clamps `page > totalPages` (see SHL-008), shows no total row count, and its
aria-labels are hardcoded English (`:27,31,44,57`, filed as CNT-017). Page reset on search change works
(`useAdminList.ts:135-145`); page reset on filter change relies on each page rebuilding the URL.

Page-level detail is filed per area: CAT-009, CAT-010, CAT-019, CNT-010, ORD-014, STK-011;
API endpoint view in API-001.

## Impact
Shop owners cannot reliably browse products by category (empty/partial pages), see more than
1000 inventory rows/comments, or see the 201st counter sale. Several lists show "empty" when the
load actually failed, so the owner cannot tell "no data" from "broken".

## Fix
Move every list to `useAdminList` with a server endpoint that accepts `offset/limit` (or `page`)
plus its filters and returns `count`; fix the hook first (SHL-003, SHL-008). For Products, push
the category filter into the query (`product_categories!inner(category_id)` + `.eq`) and sort by
name server-side or drop the name sort. Render `error` from the hook in `DataTable` (SHL-011).

## Acceptance
- Every row of the table above has Pagination = S or a documented reason why the set is bounded.
- Products filtered by category shows full pages and a count equal to the filtered total.
- A failed list load shows an error message with a retry, not the empty state.

## Progress
- Shared primitives updated in commit `a8803c4` (`useAdminList`, `DataTable`, `Pagination`, `SearchInput`, `SortableHeader`) to support `deps`, `refetch()`, out-of-range page clamping, `totalLabel`, `error`/`onRetry` rendering instead of empty state, initial loading state, and `aria-sort`.
- Kept `Status: open` because per-page adoption (Products, Brands, Inventory, Categories, Comments, Coupons, Banners, Bundles, Receipts, Stocktakes, Suppliers, Reservations, Counter sales, Reorder, Margins, Audit, Users, Orders) happens in the `CAT`, `ORD`, `STK`, and `CNT` area rounds per `FIX-PLAN.md`.
- Tests: `artifacts/store/src/__tests__/use-admin-list.test.ts`.

## Resolution
- Adopted `useAdminList`, `<Pagination>`, `<SearchInput>`, and error/retry rendering across the remaining growing admin list pages in Round B (`OrdersPage`, `CouponsPage`, `ReservationsPage`, `CounterSalesPage`, `BrandsPage`, `CategoriesPage`, `BundlesPage`, `InventoryPage`, `ReceiptsPage`, `SuppliersPage`, `StocktakesPage`, `CommentsPage`, `ReorderPage`, `StocktakeVariancePage`, `StocktakeRecentLines`, `VariantMovementHistoryModal`), backed by server-side `limit`/`offset`/`q` + `{ count: "exact" }` endpoints.
- Small/bounded tables (`Dashboard`, `Banners`, `Pages`, `Notifications`, `Margins`) are documented as bounded; `Users`, `Audit`, and `Products` already paginate server-side.
- Tests: `artifacts/store/src/__tests__/use-admin-list.test.ts`, `artifacts/store/src/__tests__/round-b-pagination-search.test.ts`.
