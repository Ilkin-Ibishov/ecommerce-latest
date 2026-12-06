# CNT-007: Banner, comment and store-setting writes report success when the database write failed

Status: fixed
Severity: medium
Type: defect
Area: Banners, Comments, Pages, Users, store_settings API
Files: artifacts/api-server/src/routes/admin/banners.ts:32-38, artifacts/api-server/src/routes/admin/banners.ts:43-45, artifacts/api-server/src/routes/admin/comments.ts:10-12, artifacts/api-server/src/routes/admin/comments.ts:17-19, artifacts/api-server/src/routes/admin/settings.ts:31-37, artifacts/store/src/pages/admin/BannersPage.tsx:107, artifacts/store/src/pages/admin/BannersPage.tsx:114-119, artifacts/store/src/pages/admin/CommentsPage.tsx:25-58, artifacts/store/src/pages/admin/PagesPage.tsx:121-122, artifacts/store/src/pages/admin/UsersPage.tsx:58-67

## Problem
Both layers ignore failures. On the API side, the banner PATCH/DELETE, comment PATCH/DELETE and
`PATCH /admin/settings` handlers `await` the Supabase call without reading `error`. They write an
audit row and return `{ success: true }` regardless. On the UI side, several pages call `adminFetch`
(which never throws on HTTP errors) and do not check `res.ok`. They update local state or show a
success toast anyway.

## Evidence
```ts
// banners.ts:32-38
await (ctx.admin as any).from("banners").update({...}).eq("id", id);
writeAudit({... action: "update_banner" ...});
return res.json({ success: true });
// comments.ts:10-12 — same pattern for moderate_comment; :17-19 for delete_comment
// settings.ts:31-37 — upsert result discarded, then { success: true }
```
```ts
// CommentsPage.tsx:26-27
await adminFetch(apiUrl(`/admin/comments/${id}`), { method: "PATCH", ... });
setComments((prev) => prev.map((c) => c.id === id ? { ...c, approved } : c));
// PagesPage.tsx:121-122 — adminFetch DELETE, then a "deleted" toast without checking res.ok
// BannersPage.tsx:107 — adminFetch DELETE without res.ok; :114-119 toggleActive has no try/catch (unhandled rejection, no feedback)
// UsersPage.tsx:58-67 — onConfirm has no try/finally: a network error leaves roleSaving set and the select disabled
```
Also, a PATCH/DELETE on a non-existent id returns success, and the audit log records an action that
never happened.

## Impact
The owner believes a comment was approved, a banner deleted or a setting stored, but the storefront
shows otherwise. The audit log is no longer reliable evidence.

## Fix
API: check `error` on each of these Supabase calls and return 4xx/5xx without writing the audit row.
For PATCH/DELETE, add `.select("id")` and return 404 when no row matched. UI: use `adminJson` (it
throws on non-OK) or check `res.ok` in the listed handlers, and show the error. Wrap
`UsersPage.onConfirm` in try/finally.

## Acceptance
- A forced DB error on each listed route yields a non-2xx response and no audit row.
- Each listed UI action shows an error and leaves the list unchanged when the API fails.

## Resolution
- **Commit:** `880170b`
- **Changes:**
  - Verified `artifacts/api-server/src/routes/admin/banners.ts`, `comments.ts`, and `settings.ts` already guard Supabase writes with `sendDbError` and `.select("id")` 404 checks before calling `writeAudit` (from API-013).
  - Updated `artifacts/store/src/pages/admin/BannersPage.tsx` to use `adminJson` on delete, wrap `handleDelete` and `toggleActive` in `try/catch`, surface `load` errors, and display a visible `role="alert"` error banner without mutating/reloading on failure.
  - Updated `artifacts/store/src/pages/admin/CommentsPage.tsx` to replace unguarded `adminFetch` calls with `adminJson` in `approve`, `remove`, and `handleBulkApprove`, update state only for succeeded IDs, handle load errors, and display a visible `role="alert"` error banner.
  - Updated `artifacts/store/src/pages/admin/SettingsPage.tsx` to verify `res.ok` on initial load and clear prior success banners on failed saves while displaying `role="alert"` error feedback.
  - Note: `PagesPage.tsx` and `UsersPage.tsx` were outside Wave 2B CNT file boundaries and left untouched.
- **Tests:** `artifacts/store/src/__tests__/cnt-wave2b-medium.test.ts` (CNT-007 API 404/500/no-audit + CommentsPage/BannersPage failed-write UI tests).
