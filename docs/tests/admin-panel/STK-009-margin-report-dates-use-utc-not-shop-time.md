# STK-009: Margin report day boundaries are UTC, not the shop's local day

Status: fixed
Severity: medium
Type: business
Area: Margin report (MarginReportPage)
Files: artifacts/store/src/pages/admin/MarginReportPage.tsx:15, artifacts/store/src/pages/admin/MarginReportPage.tsx:20, artifacts/store/src/pages/admin/MarginReportPage.tsx:41, supabase/migrations/20261130061537_remote_schema.sql:1491

## Problem
The default range is computed with `toISOString().split("T")[0]` (a UTC date) and sent as `${from}T00:00:00Z` to
`${to}T23:59:59Z`. For a shop in Baku (UTC+4) a "day" in the report is 04:00–03:59:59 local time: sales made between
midnight and 04:00 are booked on the previous day, and between local 00:00 and 04:00 the default "to" date is yesterday.
The SQL end bound is exclusive (`posting_date < p_end_date`), so the last second of the range is also dropped.

## Evidence
- `d.toISOString().split("T")[0]` and `new Date().toISOString().split("T")[0]` (MarginReportPage.tsx:15-20).
- `from: \`${from}T00:00:00Z\`, to: \`${to}T23:59:59Z\`` (MarginReportPage.tsx:41-42).
- `WHERE sm.posting_date >= p_start_date AND sm.posting_date < p_end_date` (remote_schema.sql:1491).
- No validation that `from <= to`; a reversed range silently returns the empty state.

## Impact
Daily and monthly margin figures do not match the till or the owner's own day; month-end totals shift a few hours of sales
into the wrong month.

## Fix
Build the bounds from local dates: start = local midnight of `from`, end = local midnight of the day after `to`, both
converted with `new Date(y, m, d).toISOString()`; default the inputs from local date parts, not `toISOString()`. Reject or
swap a reversed range in the form.

## Acceptance
- A counter sale posted at 01:30 local time on the 5th is included when the range is 5th–5th, and excluded for 4th–4th.
- At 02:00 local time the default "to" date is today's local date.
- A unit test for the date-bound helper covers a UTC+4 offset.

## Resolution
- Added `formatShopDateInput` and `buildMarginDateBounds` (defaulting to `SHOP_UTC_OFFSET_MINUTES = 240`, `Asia/Baku` UTC+4) in `artifacts/store/src/pages/admin/MarginReportPage.tsx` so default `from`/`to` dates and query bounds use shop-local midnight (`[from 00:00:00+04:00, to+1d 00:00:00+04:00)`) and normalize reversed ranges.
- Updated `artifacts/api-server/src/routes/admin/margins.ts` to resolve date-only query strings in UTC+4 and reject invalid or reversed bounds with HTTP 400.
- Verified with unit tests in `artifacts/store/src/__tests__/stk-wave2c-medium.test.ts`.
