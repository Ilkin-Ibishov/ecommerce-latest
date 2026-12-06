# CNT-020: Load failures are shown as "no data" on Users, Audit, Banners and Comments

Status: fixed
Severity: low
Type: ux
Area: Users, Audit, Banners, Comments, Settings
Files: artifacts/store/src/pages/admin/UsersPage.tsx:46-47, artifacts/store/src/pages/admin/UsersPage.tsx:111, artifacts/store/src/pages/admin/AuditPage.tsx:116, artifacts/store/src/pages/admin/BannersPage.tsx:40-45, artifacts/store/src/pages/admin/CommentsPage.tsx:17-23, artifacts/store/src/components/admin/DataTable.tsx:27-28, artifacts/store/src/pages/admin/SettingsPage.tsx:108-111

## Problem
- `useAdminList` returns `error`, but `UsersPage` does not read it. A failed `/admin/users` request
  renders the "no users" empty state.
- `AuditPage`, `BannersPage.load` and `CommentsPage` read `data` from Supabase and ignore `error`, so
  a failed query becomes an empty list. `BannersPage.load` also never clears `loading` if the promise
  rejects.
- `DataTable` renders an empty `<tbody>` while the first load is in flight (`loading && rows.length
  === 0`), so the Users and Audit tables show headers and nothing, with no loading indicator.
- `SettingsPage` does not check `r.ok` before `r.json()`. It stores the error body as `settings` and
  only fails when it reaches `data.colors`.

## Evidence
```ts
// UsersPage.tsx:46-47 — `error` not destructured
const { rows: users, count, loading, page, totalPages, search, searchInput, setSearchInput } = useAdminList<AdminUser>(...)
// BannersPage.tsx:42
const { data } = await (supabase as any).from("banners").select("*").order("sort_order");
// DataTable.tsx:28
const showEmpty = !loading && rows.length === 0;
```

## Impact
An outage or an expired session looks like "the shop has no customers / no banners / no comments".
The owner may act on that, for example by recreating banners.

## Fix
Render `error` from `useAdminList` in `UsersPage` with a retry. Throw on `error` in the
Audit/Banners/Comments loaders and show an error block. Give `DataTable` a loading row when
`loading && rows.length === 0`. In `SettingsPage`, check `r.ok`.

## Acceptance
- With the API stopped, `/admin/users`, `/admin/audit`, `/admin/banners`, `/admin/comments` show an error message, not an empty state.
- The first load of Users shows a loading indicator.

## Resolution
Fixed 2026-12-06 in Round A (`2ac6140`). `DataTable.tsx`, `AuditPage.tsx`, and `SettingsPage.tsx` were already updated in prior rounds; in Round A, wired `error` and `refetch` from `useAdminList` into `<DataTable>` in `artifacts/store/src/pages/admin/UsersPage.tsx`, and suppressed empty-state rendering when initial load fails in `BannersPage.tsx` and `CommentsPage.tsx` (adding retry buttons). Covered by `artifacts/store/src/__tests__/cnt-020-shl-004-error-states.test.ts`.
