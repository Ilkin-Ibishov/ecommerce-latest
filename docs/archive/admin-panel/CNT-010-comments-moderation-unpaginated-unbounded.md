# CNT-010: Comment moderation loads every comment at once, with no pagination, search or filter

Status: fixed
Severity: medium
Type: performance
Area: Comments (`/admin/comments`)
Files: artifacts/store/src/pages/admin/CommentsPage.tsx:17-23, artifacts/store/src/pages/admin/CommentsPage.tsx:48-58, artifacts/store/src/pages/admin/CommentsPage.tsx:69-70, artifacts/store/src/pages/admin/CommentsPage.tsx:78-86

## Problem
The page fetches every row of `comments` with a user join and a product-plus-translations join, in a
single request with no `range`. It then splits the rows client-side into pending and approved.
PostgREST caps responses at the project's max-rows (Supabase default 1000), so once the shop passes
that many comments, the oldest ones (including old pending ones) vanish from the list with no hint.
There is no pagination, no search by text/author/product, and no filter beyond the pending/approved
split. The project's own list pattern (`useAdminList` + `<Pagination>` + `<SearchInput>`) is not
used.

## Evidence
```ts
// CommentsPage.tsx:19-22
supabase.from("comments")
  .select("*, users(full_name, phone), products(slug, product_translations(lang_code, title))")
  .order("created_at", { ascending: false })
  .then(({ data }) => { setComments(data ?? []); setLoading(false); });
```
Bulk approve (48-58) sends one PATCH per comment sequentially. The button has no disabled/progress
state, so double-clicking sends everything twice. If one call fails midway, the UI still marks every
selected comment approved.
(Assumed: the 1000-row cap is Supabase's default `max_rows`; the repo has no `supabase/config.toml` overriding it.)

## Impact
The moderation queue gets slower to load as comments accumulate, and past the row cap old pending
comments can never be moderated. Bulk actions give wrong feedback.

## Fix
Move the page to `useAdminList` with server-side `range` and `count: "exact"`, a status filter (pending/
approved) passed as a query param, and `<SearchInput>` over comment text. Disable the bulk button while
it runs and update only the ids that succeeded.

## Acceptance
- The page requests one page (e.g. 30 rows) at a time and shows `<Pagination>`.
- With more than 1000 comments, the oldest pending comment is reachable.
- Bulk approve cannot be triggered twice concurrently, and a failed id stays pending.

## Resolution
- Migrated `CommentsPage.tsx` to `useAdminList` (page size 25) with server-side `.range()`, `{ count: "exact" }`, status filter (`all` / `pending` / `approved`), `<SearchInput debounceMs={0} />` over `content`, `<Pagination>`, and `bulkApproving` state disabling the bulk approve button while running.
- Tests: `artifacts/store/src/__tests__/cnt-020-shl-004-error-states.test.ts`, `artifacts/store/src/__tests__/cnt-wave2b-medium.test.ts`.
