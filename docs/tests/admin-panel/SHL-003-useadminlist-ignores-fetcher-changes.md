# SHL-003: `useAdminList` never refetches when the fetcher changes: filters and post-mutation refresh do nothing

Status: fixed
Severity: high
Type: bug
Area: shared list hook; Users, Brands (and workarounds in Orders, Audit)
Files: artifacts/store/src/lib/hooks/useAdminList.ts:126-127, artifacts/store/src/lib/hooks/useAdminList.ts:148-170, artifacts/store/src/pages/admin/UsersPage.tsx:33-47, artifacts/store/src/pages/admin/UsersPage.tsx:104, artifacts/store/src/pages/admin/BrandsPage.tsx:77-100, artifacts/store/src/pages/admin/AuditPage.tsx:203-221, artifacts/store/src/pages/admin/OrdersPage.tsx:105-109

## Problem
Shared-hook root cause of CNT-005 (Users) and of the Brands refresh failure (related: CAT-010).
The hook stores the fetcher in a ref and its fetch effect depends only on
`[offset, pageSize, search]`. Pages that put a filter or a refresh counter into the fetcher's
`useCallback` deps expect a refetch; none happens. Orders and Audit discovered this and work
around it by remounting the whole list with a `key`; Users and Brands did not.

## Evidence
- `useAdminList.ts:126-127` — `fetcherRef.current = opts.fetcher;`
- `useAdminList.ts:170` — `}, [offset, pageSize, search]);` (fetcher not a dependency).
- Users: fetcher deps `[roleFilter, refreshKey]` (`UsersPage.tsx:43`); changing the role select
  (`:104`) or creating a staff user (`AddStaffModal onCreated={() => setRefreshKey(k => k + 1)}`,
  `:114`) changes only the fetcher → the table keeps showing the old rows.
- Brands: `refresh()` bumps `refreshKey` (`BrandsPage.tsx:77-79`), fetcher deps `[refreshKey]`
  (`:100`, with an `eslint-disable` for exhaustive-deps). Create/edit/delete/reorder call
  `refresh()` (`:165, :180, :195, :373`) → list not reloaded; a deleted brand stays on screen.
- Workarounds: `AuditPage.tsx:220` `key={`${actionFilter}|${dateFrom}|${dateTo}`}`,
  `OrdersPage.tsx:109` `key={status}` — each remount throws away rows and search input state.

## Impact
Owner filters customers by role and sees an unfiltered list; adds a staff member or deletes a
brand and the screen does not reflect it, inviting duplicate creates or repeated deletes.

## Fix
In `useAdminList`, add a `deps` (or `filters`) option that is part of the fetch effect's
dependency list and resets to page 1 when it changes, plus a returned `refetch()`; use them in
Users and Brands and remove the key-remount hacks in Orders and Audit.

## Acceptance
- Changing the Users role filter on page 1 issues a new `/admin/users?role=…` request.
- Deleting a brand removes it from the list without a manual reload.
- A hook test with a mocked fetcher asserts a refetch when `deps` change and when `refetch()` is called.

## Resolution
- Updated `artifacts/store/src/lib/hooks/useAdminList.ts`: added optional `deps` (resets to page 1 and refetches on shallow change), added returned `refetch()`, and added out-of-range page clamping. Kept `fetcher` out of the fetch effect dependency array (invoked via `fetcherRef.current`) so callers passing inline arrow fetchers never enter an infinite fetch/abort loop.
- Page-level adoption (`UsersPage`, `BrandsPage`, removing `key` workarounds in `OrdersPage` and `AuditPage` — switching them to `deps`/`refetch()`) belongs to the respective area rounds (`CNT-005`, `CAT-010`, `ORD`).
- Commits: `a8803c4`, `46f765f`
- Tests: `artifacts/store/src/__tests__/use-admin-list.test.ts` (asserts inline un-memoized arrow `fetcher` fetches once on mount without looping/aborting, refetch + page-1 reset on `deps` changes, manual `refetch()`, and out-of-range page clamping).
