# ORD-012: Order detail shows "Saved" for notes that were not saved and treats load errors as "not found"

Status: fixed
Severity: medium
Type: bug
Area: Orders / OrderDetailPage + notes API
Files: artifacts/store/src/pages/admin/OrderDetailPage.tsx:91-107, artifacts/store/src/pages/admin/OrderDetailPage.tsx:171-180, artifacts/store/src/pages/admin/OrderDetailPage.tsx:386-389, artifacts/api-server/src/routes/admin/orders.ts:230-238

## Problem
`handleSaveNotes` never checks the response and has no try/catch: an error response still shows "Saved", and a network error leaves the button stuck on "Saving…". The API side also ignores the update error and returns `{ success: true }` even for an unknown order id. The notification "Retry" button gives no feedback and ignores failures. The initial load ignores the Supabase `error`, so a network/RLS failure renders "Order not found".

API-002 records that `orders.admin_notes` is absent from the tracked schema, so against a freshly migrated database every notes save fails — and this page still reports "Saved". API-002 owns the missing column; this task owns the false success.

## Evidence
- `OrderDetailPage.tsx:171-180` `setNotesSaving(true); await adminFetch(...); setNotesSaving(false); setNotesSaved(true);`
- `orders.ts:235-237` `await (ctx.admin as any).from("orders").update({ admin_notes: … }).eq("id", rawId); writeAudit(...); return res.json({ success: true });`
- `OrderDetailPage.tsx:386-389` retry: `await adminFetch(...); setSaved((v) => !v);` — no `res.ok` check, no pending state.
- `OrderDetailPage.tsx:93-96` `.then(({ data }) => { setOrder(data); … })` — `error` discarded; `:199-204` renders not-found when `order` is null.

## Impact
Internal notes (courier instructions, call outcomes) are lost while the admin believes they were saved; transient errors look like deleted orders.

## Fix
In `orders.ts` notes route return the update error (404 when no row matched, via `.select("id")`). In `OrderDetailPage.tsx` wrap notes save and retry in try/catch, check `res.ok`, show `error`; distinguish load error from not-found.

## Acceptance
- A 500 from the notes endpoint shows an error, not "Saved".
- PATCH notes on a non-existent id returns 404.

## Resolution
- Updated `artifacts/store/src/pages/admin/OrderDetailPage.tsx`:
  - `loadOrder` now distinguishes PostgREST 0-row (`PGRST116`) not-found from database/network load errors, rendering an error alert with a Retry button instead of "Order not found" on load failures.
  - `handleSaveNotes` clears prior saved state, parses server `{ error }` responses on non-OK status, surfaces errors in a `role="alert"` banner without reporting "Saved", and resets `notesSaving` in `finally`.
  - Notification retry now runs `handleRetryNotification` with `retryingNotifId` pending state, `res.ok` checking, error surfacing, and a dedicated `notifRefreshKey` so retrying a notification no longer corrupts the status Save button state.
- Verified `artifacts/api-server/src/routes/admin/orders.ts` already returns 404 when the order is missing and propagates `writeErr`.
- Added unit tests in `artifacts/store/src/__tests__/ord-cnt-wave2c-medium.test.ts`.
