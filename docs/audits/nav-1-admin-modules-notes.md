# NAV-1 build notes

Built 2026-12-18 by three parallel sub-agents on `modules.ts` (written first by the orchestrator), each audited
and merged into `claude/spec-nav-admin-modules-52a3f4`: shell (Sonnet), module header (Sonnet), Bu gün and
Hesabatlar (Haiku).

## Changed
- Map: `admin-layout/modules.ts`, `useNeedsYouCounts.ts` (one shared `GET /admin/inbox?limit=1`). `nav.ts` keeps only
  `isStaffAllowedAdminPath`.
- Shell: flat module sidebar, Settings pinned; phone sheet rows with tab subtitles; bell on every width; module ›
  tab trail; bottom bar and Ctrl K (`palette-entries.ts`) read the map.
- Header: `ModuleHeader`, `ModuleTabs`, `module-chrome.ts`, `ui/chip-links.tsx`. On a tab's own route
  `AdminPageHeader` portals its actions and subtitle into the header and drops its h1. Orders and Products lose
  their duplicate main link; Orders' status row is chips; Settings drops its Paket link.
- Bu gün: `TodayTiles` + `useTodaySales` (two `/admin/money/summary` calls), queue, reports link.
  `ReportsPage` at `/admin/reports` holds everything that left.
- Tests rewritten, none deleted: `admin-shell-nav`, `s9-order-desk-ui`, `shl-010-016-ui` (SHL-010 now checks the
  queue row and tile), `dashboard-revenue` and `shl-wave2b-medium` render ReportsPage. New: `nav-modules`,
  `module-header`, `today-tiles`; E2E `admin-modules-nav`, `admin-module-header`, `admin-today-reports`, edits to
  `admin-panel` and `staff-access`.

## Assumptions
- On a tab's own route the h1 is the module label (Coupons page heading is "Customers").
- `LowStockAlert` is no longer rendered; its file stays (spec: components are not deleted).

## Gaps
- G-NAV1-1 (open, #467): Hesabatlar leaves out till sales. G-NAV1-2: ruled 2026-12-18 (delivery day).

## Not verified
Playwright E2E and `api-integration` (need a server and Supabase; CI runs them). No browser check yet: G4 demo.

## Output
Run on `1fe37014` (after the DRY/SOLID and test-audit rounds):
- `pnpm run typecheck`: exit 0.
- `pnpm run audit:invariants`: "All invariant checks passed."
- Unit (`store-unit` + `env-validation`, `--maxWorkers=8`): "Test Files 353 passed (353)", "Tests 2492 passed (2492)", 398.85 s.
- `docs:size`: 332370 B of 350000 B.
- Not run locally: Playwright E2E (three NAV-1 specs plus `staff-access`, `admin-panel` edits) and `api-integration`; both run in CI.

## Refactor rounds
- DRY/SOLID: one `CountPill`, `routePath`, `activeRouteFor`, `PAGE_TITLE_CLASS`, palette `pageEntry`; `ChipLinks` uses `UnderlineTab`;
  the module-chrome context moved to `components/admin`; unused `inboxCount` prop dropped; error boxes use `Notice`.
- Test audit: map rules in one file (`nav-modules`), route check against `App.tsx`, no `as unknown as`, new hook tests
  (`needs-you-counts`, `today-sales`), more `TodayTiles` and header cases; E2E gift-box test no longer needs seed data,
  seller tab checks (AC4) and back button (AC10) added. Dead `StockSignals.tsx` removed; `TodayNumbers` → `PeriodNumbers`.
- Visible change: a URL with a trailing slash now highlights its module.
