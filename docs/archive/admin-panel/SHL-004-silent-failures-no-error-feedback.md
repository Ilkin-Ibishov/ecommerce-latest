# SHL-004: Admin mutations and loads fail silently; UI shows success after the server refused

Status: fixed
Severity: high
Type: defect
Area: all admin pages; shared hook and fetch helpers; Dashboard
Files: artifacts/store/src/pages/admin/CouponsPage.tsx:52-60, artifacts/store/src/pages/admin/CommentsPage.tsx:25-40, artifacts/store/src/pages/admin/ProductsPage.tsx:173-214, artifacts/store/src/pages/admin/CategoriesPage.tsx:99-119, artifacts/store/src/pages/admin/BannersPage.tsx:105-109, artifacts/store/src/pages/admin/BrandsPage.tsx:192-198, artifacts/store/src/lib/hooks/useAdminList.ts:161-167, artifacts/store/src/lib/queries/orders.ts:56-60, artifacts/store/src/pages/admin/AuditPage.tsx:116, artifacts/store/src/pages/admin/DashboardPage.tsx:98-170

## Problem
Cross-cutting convention finding; per-area symptoms are filed as CNT-007, CNT-020, CAT-011,
ORD-006 and ORD-012. This one covers the shared helpers and the missing rule.
There is no shared error convention. 20 mutation calls `await adminFetch(...)` and ignore the
response, then update local state as if it succeeded. List loads turn errors into "empty". Only
two admin files use the toast system; others use `alert()`, inline text, or nothing.

## Evidence
- `grep -rnE "^\s*await adminFetch\(" pages/admin components/admin` → 20 hits whose `Response`
  is discarded, e.g.:
  - `CouponsPage.tsx:53-54` — `await adminFetch(…DELETE); setCoupons(prev => prev.filter(...))`
  - `CouponsPage.tsx:58-59` — toggle active, then flips `is_active` locally regardless.
  - `CommentsPage.tsx:26-27`, `:39-40` — approve/delete, then update list regardless.
  - `ProductsPage.tsx:175-180` (bulk flag), `:191-197` (bulk delete; also `setCount(c => c - ids.length)`), `:209-211` (delete).
  - `CategoriesPage.tsx:100, 102, 119`; `BannersPage.tsx:107`; `BrandsPage.tsx:194` (plus `catch { // Silently fail }` at `:196-198`); `BundlesPage.tsx:54`; `PriceCell.tsx:22`; `BulkPriceModal.tsx:33`.
- `adminFetch` does not throw on HTTP errors (`admin-fetch.ts:3-14`), so a 403 (non-admin,
  expired session — SHL-007), 400 (validation) or 403 (store suspended) looks like success.
- Lists: `useAdminList` sets `error` (`useAdminList.ts:165`) but no page reads it (Orders
  `OrdersPage.tsx:60`, Users `UsersPage.tsx:46-47`, Audit `AuditPage.tsx:122`, Brands
  `BrandsPage.tsx:103`). `getOrders` and the Audit fetcher drop the Supabase `error` entirely
  (`orders.ts:56-60`, `AuditPage.tsx:116`).
- Dashboard: none of the nine `Promise.all` results' `.error` is checked (`DashboardPage.tsx:98-170`);
  a failure shows zeros.
- `grep -rln "toast(" pages/admin components/admin` → 2 files (`PagesPage.tsx`, `PageEditorPage.tsx`);
  `alert(` is used in 5 files (`ReservationsPage.tsx:69,89`, `SuppliersPage.tsx`, `ReceiptDetailPage.tsx`, `StocktakeVariancePage.tsx`, `AgedReservationsList.tsx`).

## Impact
The owner deletes a coupon or approves a comment, sees it gone/approved, and later finds it still
live. Bulk deletes decrement the counter even when nothing was deleted. Data-integrity confusion
and repeated actions; no way to tell an outage from an empty shop.

## Fix
One rule, one helper: route all admin mutations through `adminJson` (which throws on `!res.ok`),
update state only after it resolves, and show failures with the existing `toast` from
`@/hooks/use-toast` using `t()` keys. Render `useAdminList().error` inside `DataTable` (SHL-011).
Make `getOrders`/fetchers `throw` on `error`. Check `.error` on every dashboard query.

## Acceptance
- `grep -rnE "^\s*await adminFetch\(" artifacts/store/src/pages/admin artifacts/store/src/components/admin` returns nothing.
- Forcing `DELETE /admin/coupons/:id` to 500 leaves the coupon in the list and shows a toast.
- Forcing the orders query to fail shows an error row, not "no orders".
- No `alert(` in `pages/admin` or `components/admin`.

## Progress
- Shared error infrastructure added across SHL commits (`a8803c4`, `3fa28b1`, `f1062f0`, `e7a8ec9`, `be2294a`):
  - `toastAdminError` and `toastAdminSuccess` in `artifacts/store/src/hooks/use-toast.ts`
  - `AdminApiError` + safe JSON parsing in `adminJson` (`artifacts/store/src/lib/admin-fetch.ts`)
  - `error` + `onRetry` alert rendering in `DataTable` (`artifacts/store/src/components/admin/DataTable.tsx`)
  - Error banner + Retry + `toastAdminError` in `DashboardPage` (`artifacts/store/src/pages/admin/DashboardPage.tsx`)
  - `500 Internal server error` (instead of 403/401) on DB/auth-service errors in `requireAdmin` (`artifacts/api-server/src/middlewares/requireAdmin.ts`)
- Kept `Status: fixed` because migrating individual pages' `await adminFetch(...)` / `alert(...)` / ignored query errors belongs to the `CAT`, `ORD`, `STK`, and `CNT` area rounds per `FIX-PLAN.md`.
- Tests: `artifacts/store/src/__tests__/admin-toast-error.test.ts`, `artifacts/store/src/__tests__/use-admin-list.test.ts`, `artifacts/store/src/__tests__/dashboard-revenue.test.ts`, `artifacts/store/src/__tests__/admin-session-expiry.test.ts`, `artifacts/api-server/tests/auth-middleware.test.ts`.

## Resolution
Closed 2026-12-06 in Round A (`2ac6140`). Migrated the final remaining `await adminFetch(...)` mutation in `artifacts/store/src/pages/admin/PagesPage.tsx` to `adminJson`, replaced both `alert(...)` calls in `artifacts/store/src/components/admin/AgedReservationsList.tsx` with inline `role="alert"` + `toast` + `adminJson`, and added `!res.ok` error surfacing in `OrderDetailPage.tsx` `handleTestSend`. Verified `grep -rnE "^\s*await adminFetch\("` and `alert(` under `pages/admin` and `components/admin` return zero matches. Covered by `artifacts/store/src/__tests__/cnt-020-shl-004-error-states.test.ts`.
