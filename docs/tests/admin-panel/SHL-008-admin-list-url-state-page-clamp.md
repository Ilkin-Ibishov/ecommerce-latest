# SHL-008: Admin list URL state: out-of-range pages, search state desync, filters not in the URL

Status: fixed
Severity: medium
Type: bug
Area: `useAdminList`, `Pagination`; Orders, Users, Audit, Brands
Files: artifacts/store/src/lib/hooks/useAdminList.ts:112-117, artifacts/store/src/lib/hooks/useAdminList.ts:179, artifacts/store/src/components/admin/Pagination.tsx:21-36, artifacts/store/src/pages/admin/AuditPage.tsx:177, artifacts/store/src/pages/admin/AuditPage.tsx:187-216

## Problem
The URL is only half the source of truth. `page` is read from the URL but never clamped to
`totalPages`; `q` is copied from the URL into state once at mount and never re-read; Audit's
filters live only in component state.

## Evidence
- Out of range: `page` comes from `parseAdminListParams` (`useAdminList.ts:112`), `totalPages =
  Math.ceil(count / pageSize)` (`:179`), nothing compares them. Deleting the last row of the last
  page, or opening `?page=9` with 3 pages, shows the empty state ("no results") and
  `Pagination` renders a Prev link plus "Page 9 of 3" (`Pagination.tsx:28,64`) — the list looks
  empty although data exists.
- Search desync: `useState(urlQ)` for both `searchInput` and `search` (`useAdminList.ts:116-117`).
  When the URL changes while the component stays mounted (e.g. clicking the sidebar "Orders" link
  `/admin/orders` while on `/admin/orders?q=ali`), `page` follows the URL but `search` stays "ali":
  the input still shows "ali" and results stay filtered while the URL says unfiltered.
- Audit: filters are `useState` (`AuditPage.tsx:187-189`); every change navigates to
  `/admin/audit?page=1` (`:207,211,215`) and `buildHref` writes only `page` (`:177`) — reload,
  back, or a shared link loses the action/date filter.
- Totals: `Pagination` takes no `count`, so no list shows "N results" consistently (Orders and
  Audit render their own counters, Users/Brands none).

## Impact
Owners land on blank pages after deletes or from bookmarked links, see a search box whose text
does not match the results, and cannot bookmark or share a filtered audit view.

## Fix
In `useAdminList`: sync `searchInput`/`search` from `urlQ` when `rawSearch` changes; after a
fetch, if `page > max(1, totalPages)` `navigate(..., { replace: true })` to the last page. Let the
hook own arbitrary filter params in the URL (generalise `buildAdminListHref`, which already
preserves other params) and use them in Audit. Optionally pass `count` to `Pagination` for a
"N results" label.

## Acceptance
- Opening `/admin/orders?page=999` redirects to the last page.
- Navigating from `/admin/orders?q=ali` to `/admin/orders` clears the input and the filter.
- Reloading `/admin/audit` after choosing an action keeps the filter.
- `admin-list.property.test.ts` gains cases for clamp and URL→state sync.

## Resolution
Verified and hardened `artifacts/store/src/lib/hooks/useAdminList.ts`:
- `useAdminList` clamps out-of-range pages to `Math.max(1, Math.ceil(count / pageSize))` via `navigate(..., { replace: true })` while preserving non-list query params (`role`, `status`, etc.).
- External URL `q` changes sync back into `searchInput` and `search` via `lastCommittedQRef` without clobbering active typing.
- `buildAdminListHref` normalizes non-integer/invalid page values (`Math.floor` / `Number.isFinite`) while preserving arbitrary non-list query parameters on pagination and search.
- Covered by `artifacts/store/src/__tests__/shl-wave2b-medium.test.ts` (note: `AuditPage.tsx` was left untouched per Wave 2B SHL boundary).
