# SHL-009: Dashboard date ranges: chart shows an extra (future) day, "This month" compared with a full month, stale responses overwrite newer ones

Status: fixed
Severity: medium
Type: bug
Area: Dashboard
Files: artifacts/store/src/lib/dashboard-date-range.ts:12-39, artifacts/store/src/pages/admin/DashboardPage.tsx:89-97, artifacts/store/src/pages/admin/DashboardPage.tsx:176-188, artifacts/store/src/pages/admin/DashboardPage.tsx:293-297

## Problem
Three independent date/time defects make the dashboard's trend data wrong or flaky.

## Evidence
- Extra day: `to` is today 23:59:59 (`dashboard-date-range.ts:14`), `from` is 00:00 N-1 days
  earlier (`:18`). `totalDays = Math.round((to - from) / 86400000) + 1` (`DashboardPage.tsx:176`)
  → for "7d": `round(6.99999) + 1 = 8`. The loop (`:178-182`) adds a bucket for tomorrow, so the
  chart always ends with a zero-revenue future day (same for 30d, 90d, this month).
- Unequal comparison: "This month" compares 1st..today with the *whole* previous month
  (`dashboard-date-range.ts:34-37`). On the 5th, revenue/orders/customers deltas are about -85%
  every month (`KpiCard` arrows red) although the shop may be growing. The 7/30/90-day presets
  compare equal lengths; this one does not.
- Race: `load` is recreated on every `dateRange` change and fired from `useEffect`
  (`DashboardPage.tsx:293-295`) with no abort or sequence check; its later steps `await` more
  round trips (`:213-292`). Switching 90d → 7d quickly lets the slower 90d response call
  `setKpis`/`setTopProducts` after the 7d one, showing 90-day numbers under the "7 days" button.
- Day buckets use the browser's local timezone (`d.getDate()`, `:180,185`) while the label says
  nothing about timezone; an admin outside Baku sees orders shifted between days (low on its own).

## Impact
Misleading trend: a permanent fake "drop" at month start and a phantom empty day; occasionally
numbers that belong to another range.

## Fix
Compute `totalDays` with `Math.floor` (or iterate dates until `> to`). Compare "This month" with
the same day-span of the previous month (1st..same day). Guard `load` with an `AbortController`
or a request id ref and ignore stale results. Bucket by the shop's timezone (a store setting) or
let SQL bucket (`date_trunc` with `AT TIME ZONE`) as part of SHL-006.

## Acceptance
- Unit test for `getDateRange` + bucket builder: "7d" yields exactly 7 buckets ending today.
- On the 5th, "This month" compare range is 1st–5th of the previous month.
- Rapid preset switching ends with data matching the last clicked preset.

## Resolution
Fixed `artifacts/store/src/lib/dashboard-date-range.ts` and `artifacts/store/src/pages/admin/DashboardPage.tsx`:
- Replaced millisecond arithmetic in `getDateRange` with calendar-date math (`trailingDayRange`) so `"7d"`, `"30d"`, and `"90d"` yield exact day spans ending today with no extra future day even across DST boundaries.
- Fixed `"thisMonth"` comparison window to compare MTD (`1..now`) against the previous month's matching MTD window (`1..min(now.getDate(), prevMonthLastDay)`), instead of the full previous month.
- Added a monotonic `requestIdRef` sequence guard alongside `AbortController` in `DashboardPage` so stale async summary/signals responses can never overwrite newer preset selections.
- Covered by `artifacts/store/src/__tests__/shl-wave2b-medium.test.ts`.
