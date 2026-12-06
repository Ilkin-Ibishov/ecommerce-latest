# STK-018: Reorder page shows an endless loading skeleton to staff

Status: fixed
Severity: low
Type: ux
Area: Reorder suggestions (ReorderPage)
Files: artifacts/store/src/pages/admin/ReorderPage.tsx:29, artifacts/store/src/pages/admin/ReorderPage.tsx:45, artifacts/store/src/pages/admin/ReorderPage.tsx:92, artifacts/api-server/src/routes/admin/inventory-signals.ts:272

## Problem
`loading` starts as `true` and is only cleared by `loadData`, which runs only for admins. For a staff user the page renders
the skeleton forever, with an active "Retry" button that calls an owner-only endpoint and then shows a raw "Forbidden".
`MarginReportPage` handles the same case with an owner-only notice.

## Evidence
- `const [loading, setLoading] = useState(true);` (ReorderPage.tsx:29); `useEffect(() => { if (!roleLoading && isAdmin) loadData(); }, ...)` (lines 45-47); `{loading ? (<skeleton/>) : ...}` (line 92).
- Endpoint is owner-only: `router.get("/admin/inventory/signals/reorder", requireAdmin, ...)` (inventory-signals.ts:272).
- Pattern to copy: `if (!isAdmin) { return ... t("Admin.Margins.ownerOnlyNotice") }` (MarginReportPage.tsx:64-72).

## Impact
Staff who follow the "Reorder Suggestions" link see a page that never loads.

## Fix
After `roleLoading` is false and `!isAdmin`, render an owner-only notice (reuse the margin page's block with a Reorder key)
and do not render the Retry button.

## Acceptance
- A staff user opening `/admin/inventory/reorder` sees an owner-only message, no skeleton, no request to the reorder endpoint.

## Resolution
Closed 2026-12-06 in Round C. Added early `!isAdmin` check and localized owner-only notice (`Admin.Reorder.ownerOnlyNotice` in `az.ts`/`ru.ts`/`en.ts`) to `ReorderPage.tsx`, preventing skeleton flicker and `/admin/inventory/signals/reorder` requests for non-admin sessions. Verified in `artifacts/store/src/__tests__/stk-012-017-018-022.test.ts`.
