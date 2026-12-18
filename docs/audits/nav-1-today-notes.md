# NAV-1 Bu gün and Hesabatlar: builder notes

Branch `nav1/today-reports`. Not pushed, not merged.

## Changes
- `DashboardPage.tsx`: Bu gün = onboarding, header, error, `TodayTiles`, `TodayQueue`, link to `/admin/reports`. Range fixed at this month.
- `ReportsPage.tsx` (new): period picker, `TodayNumbers`, link to `/admin/margins`, `SalesByDay`, tables, breakdowns, `RecentOrdersTable`.
- `dashboard/TodayTiles.tsx`, `dashboard/useTodaySales.ts` (new).
- `App.tsx`: lazy import and `/admin/reports` route.
- i18n `Dashboard:` block (az, en, ru): six `tile*`/`allReportsLink` keys.
- `__tests__/today-tiles.test.ts` (new). `tests/e2e/admin-panel.spec.ts` (Dashboard block). `tests/e2e/admin-today-reports.spec.ts` (new).
- `docs/audits/INDEX.md` regenerated.

## Blocked
Three unit files still render old DashboardPage content and fail. Outside this slice's file list, so not edited:
- `src/__tests__/dashboard-revenue.test.ts` (2): KPI render and error alert. Retarget to ReportsPage.
- `src/__tests__/shl-010-016-ui.test.ts` (1): low-stock alert on Bu gün (moved out by design).
- `src/__tests__/shl-wave2b-medium.test.ts` (1): preset switching (now on Reports).

## Assumptions
- Base `43ad802b` is not an ancestor of the branch; merged without fast-forward.
- `store-unit` glob is `*.test.ts` only, so the render test is `.ts` (jsdom, `createElement`).
- Yesterday = `lastDays(2).from` (Baku).

## Not verified
- Playwright not run. `test:integration` not run.
- Failing and not in touched set, not checked on base: `db-redact` (2), `invariant-no-auth-metadata-role-reads` (2), `admin-platform-gate-scope` (1).

## Command tails
- `pnpm run typecheck`: exit 0.
- `pnpm test:unit`: `Test Files 6 failed | 344 passed (350)`; `Tests 8 failed | 2459 passed | 4 skipped (2471)`.
- `pnpm run audit:invariants`: `All invariant checks passed.`
