# ORD-017: Notification "Retry" creates a new message each click and leaves the failed one retryable

Status: fixed
Severity: low
Type: bug
Area: Orders / OrderDetailPage notifications
Files: artifacts/api-server/src/routes/admin/whatsapp.ts:24-41, artifacts/api-server/src/lib/notifications.ts:28-41, artifacts/store/src/pages/admin/OrderDetailPage.tsx:384-394

## Problem
`POST /admin/notifications/:id/retry` does not check that the notification is `failed` and does not update it; it calls `queueNotification`, which inserts a brand-new row. The original row stays `failed` with its Retry button, and the button has no pending state, so each click sends the customer another WhatsApp message.

## Evidence
- `whatsapp.ts:27-39` select by id, then `queueNotification({ … }).catch(() => {}); return res.json({ success: true });`
- `notifications.ts:29-39` `.from("notifications").insert({ … status: "pending", attempts: 0 })`.
- `OrderDetailPage.tsx:384-393` Retry rendered whenever `n.status === "failed"`; click handler has no disabled state.

## Impact
Customers receive duplicate order/status messages; the log never shows the failure as resolved.

## Fix
Retry should re-queue the same row (reset `status` to `pending`, increment `attempts`) and return 409 unless it is `failed`; disable the button while the request runs.

## Acceptance
- Retrying a failed notification twice results in one delivery attempt and no new row.

## Resolution
Closed 2026-12-06 in Round C. Replaced duplicate-creating resend in `POST /admin/notifications/:id/retry` (`whatsapp.ts` + `retryExistingNotification` in `notifications.ts`) with a conditional atomic claim (`status = "pending", attempts = N + 1` where `status = "failed"`), `404`/`409` status guards, delivery update on the same `notifications` row, and audit logging. Verified in `artifacts/store/src/__tests__/ord-016-017-coupon-retry.test.ts`.
