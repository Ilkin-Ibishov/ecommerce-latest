# CNT-005: Users page role filter does nothing, and the list does not refresh after adding staff

Status: open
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
