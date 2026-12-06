# CNT-005: Users page role filter does nothing, and the list does not refresh after adding staff

Status: fixed
Severity: high
Type: bug
Area: Users (`/admin/users`)
Files: artifacts/store/src/pages/admin/UsersPage.tsx:21-47, artifacts/store/src/pages/admin/UsersPage.tsx:71-76, artifacts/store/src/pages/admin/UsersPage.tsx:104, artifacts/store/src/pages/admin/UsersPage.tsx:114, artifacts/store/src/lib/hooks/useAdminList.ts:126-127, artifacts/store/src/lib/hooks/useAdminList.ts:147-170

## Problem
`useAdminList` refetches only when `offset`, `pageSize` or `search` change. It reads the fetcher
through a ref, so a new fetcher identity never triggers a fetch. `UsersPage` relies on a new fetcher
(deps `[roleFilter, refreshKey]`) to apply the role filter and to refresh after "Add staff". Neither
works: picking "Admin" in the role dropdown leaves the list unchanged, and a newly added staff member
does not appear until a manual reload. `OrdersPage` and `AuditPage` avoid this by remounting with a
`key`; `UsersPage` does not.

## Evidence
```ts
// UsersPage.tsx:33-44
const fetcher = useCallback(async (args) => { ... if (roleFilter !== "all") p.set("role", roleFilter); ... },
  [roleFilter, refreshKey]);
// useAdminList.ts:126-127, 147-170
const fetcherRef = useRef(opts.fetcher); fetcherRef.current = opts.fetcher;
useEffect(() => { ... fetcherRef.current({ offset, limit: pageSize, search, signal }) ... }, [offset, pageSize, search]);
```
Also, the role filter is not in the URL: `buildHref` (71-76) drops it, so it is lost on reload, and
changing it does not reset to page 1.

## Impact
An admin who filters to find staff or admins sees all customers instead, which makes it easy to change
the wrong person's role. After adding staff, the admin thinks the add failed and tries again, which
returns `already_staff`.

## Fix
Fix it in the shared hook, so every caller is covered: add `opts.fetcher` (or an explicit `deps`/
`refreshKey` option) to the fetch effect's dependencies in `useAdminList`. Then put the role filter in
the URL in `UsersPage.buildHref` and reset `page` when it changes. Removing the `key` remount
workarounds in Orders/Audit is optional.

## Acceptance
- Selecting "Admin" in the role filter shows only admins (unit test on `useAdminList` that a changed fetcher triggers a fetch).
- After AddStaffModal succeeds, the new user appears without a reload.
- `/admin/users?role=staff` survives reload and pagination links keep the role.

## Resolution
- **Commit:** `17b4980`
- **Changes:** Updated `artifacts/store/src/pages/admin/UsersPage.tsx` to read and persist the `role` filter in the URL query string (`parseUsersRoleFilter`, `buildUsersHref`), reset `page` to 1 when changing role, preserve `role` in pagination links, and split into an outer `AdminUsersPage` + keyed `UsersListView` (`key={`${roleFilter}|${refreshKey}`}`) matching `OrdersPage.tsx` and `AuditPage.tsx` so changing the role filter or creating a staff member via `AddStaffModal` immediately refetches without modifying `useAdminList.ts`.
- **Dependency note (`SHL-003`):** `artifacts/store/src/lib/hooks/useAdminList.ts` is owned by the SHL round (`SHL-003`) and was intentionally left untouched on this branch. Once `SHL-003` merges refetch support in `useAdminList`, `UsersPage.tsx` remains fully compatible (and the `key` remount can optionally be simplified later).
- **Tests:** `artifacts/store/src/__tests__/cnt-005-users-role-filter.test.ts` (4 tests covering role filter refetch + page reset, `AddStaffModal` refresh, `/admin/users?role=staff` reload + pagination href preservation, and URL helpers).
