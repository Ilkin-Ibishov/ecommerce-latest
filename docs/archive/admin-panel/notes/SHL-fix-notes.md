# SHL (Shell & Shared Infrastructure) — Wave 1 Fix Notes

Branch: `fix/admin-shl-ch` (base `claude/magaza-admin-panel-issues-dec719`)

## Commits on Branch
- `f6cbc78` — `fix(shl): scope admin platform-status gate to /admin routes (API-012)`
- `a8803c4` — `fix(shl): support deps, fetcher updates, refetch, and error/loading states in admin list primitives (SHL-003, SHL-001, SHL-004)`
- `3fa28b1` — `fix(shl): handle admin session expiry, 401/403 separation, and resilient logout (SHL-007, SHL-004)`
- `245e058` — `fix(shl): keep AdminLayout auth subscription stable across locale changes (SHL-007)`
- `f1062f0` — `fix(shl): aggregate dashboard and store-metrics revenue in Postgres excluding cancelled and refused orders (SHL-005, SHL-006, SHL-004)`
- `7e0b7f6` — `fix(shl): preserve User index signature and return 500 on auth/profile DB errors in requireAdmin (SHL-007, SHL-004)` *(replaced WIP `963147d`)*
- `d2555b4` — `test(shl): add offline unit tests for shared admin toast error helpers (SHL-004)`
- `a47bc69` — `docs(shl): close fixed tasks and add SHL Wave 1 fix notes (SHL-001, SHL-003..007, API-012)`
- `46f765f` — `fix(shl): prevent useAdminList infinite fetch loop on inline fetchers (SHL-003, SHL-001)`
- `8543e49` — `fix(shl): fix Pagination clamping and table/search a11y controls (SHL-001, SHL-004)`
- `dda20b7` — `fix(shl): deduplicate 401 dispatch and treat unknown auth errors as 500 (SHL-007)`
- `f8b948f` — `fix(shl): split dashboard migrations and align daily revenue timezone with shop local dates (SHL-005, SHL-006)`

## Tasks Fixed & Open
- **Fixed (`Status: fixed`):**
  - `API-012` — Admin platform-status gate scoped to `/admin` (`routes/admin/index.ts`).
  - `SHL-003` — `useAdminList` supports `deps` (resets to page 1), `refetch()`, and page clamping without depending on `fetcher` identity (inline arrow fetchers fetch once without looping; area pages adopt `deps`/`refetch()` per area round).
  - `SHL-005` & `SHL-006` — Postgres RPCs `get_store_metrics_orders` and `get_dashboard_summary` (with shop `p_tz` bucketing + local-calendar `fillDailyRevenueBuckets`) exclude `cancelled`/`refused_at_delivery` and avoid PostgREST's 1000-row cap (`AuditPage` dropdown belongs to `CNT`).
  - `SHL-007` — `AdminLayout` `onAuthStateChange` + `ADMIN_UNAUTHORIZED_EVENT`, `adminFetch`/`adminJson` deduplicated 401 sign-out + `AdminApiError`, `requireAdmin` 401/403/500 separation (including `status === 0`/`undefined` and non-`PGRST116` DB errors).
- **Open (`Status: open` with `## Progress`):** `SHL-001`, `SHL-004` (shared list/table/a11y controls and error-toast infrastructure complete; area rounds migrate individual pages).

## Adversarial Audit Fixes Applied
1. `useAdminList.ts`: removed `fetcherTrigger` from fetch `useEffect` deps (`[offset, pageSize, search, depsVersion, refreshNonce]` only) so inline fetchers never loop/abort.
2. `Pagination.tsx`: `prevPage`, `nextPage`, and `clampedPage > 1` now use `clampedPage` rather than raw `page`.
3. Dashboard timezone alignment: `get_dashboard_summary` accepts `p_tz text DEFAULT 'Asia/Baku'` and groups `daily_rev` by `(o.created_at AT TIME ZONE COALESCE(NULLIF(p_tz, ''), 'Asia/Baku'))::date`; `DashboardPage` sends browser `tz` (validated in `dashboard.ts`); `fillDailyRevenueBuckets` iterates local calendar dates (`getFullYear()`, `getMonth()`, `getDate()`).
4. `SHL-007` & UI/a11y: `admin-fetch.ts` dispatches `ADMIN_UNAUTHORIZED_EVENT` inside `signOutInFlight`; `requireAdmin.ts` returns 500 when `authError.status` is `0` or `undefined`; `DataTable.tsx` attaches `tabIndex={0} role="region" aria-label={caption}` only when `caption` is truthy; `SortableHeader.tsx` adds `justify-end` when `className` includes `text-right`; `SearchInput.tsx` uses `type="text"` + `role="searchbox"`.
5. File-size & migration hygiene: split `20261205120000_dashboard_summary_rpc.sql` into two single-concern migrations <= 200 lines (`20261205120200` = 29 lines, `20261205120300` = 182 lines), and split `use-admin-list.test.ts` (160) + `admin-table-controls.test.ts` (182) and `admin-fetch.test.ts` (102) + `admin-session-expiry.test.ts` (156). Every new file on the branch is <= 200 lines.

## Migrations Added
- `supabase/migrations/20261205120200_store_metrics_orders_rpc.sql` (29 lines) — `get_store_metrics_orders(timestamptz, timestamptz)`
- `supabase/migrations/20261205120300_dashboard_summary_rpc.sql` (182 lines) — `get_dashboard_summary(timestamptz, timestamptz, timestamptz, timestamptz, text)`
- Audited against `supabase/AGENTS.md` & `supabase/schema.snapshot.txt`: no `IF [NOT] EXISTS`, `SECURITY INVOKER`, `SET search_path = public`, `REVOKE ALL FROM PUBLIC, anon, authenticated` + `GRANT EXECUTE TO service_role`.
- pgTAP test: `supabase/tests/dashboard_summary.test.sql` (11 assertions including `p_tz` UTC+4 day grouping).

## Tests Added / Changed
- Store (`store-unit`): `use-admin-list.test.ts` (3 tests), `admin-table-controls.test.ts` (6 tests), `admin-fetch.test.ts` (3 tests), `admin-session-expiry.test.ts` (4 tests), `admin-toast-error.test.ts` (4 tests), `dashboard-revenue.test.ts` (5 tests).
- API (`api-integration` mocked offline): `auth-middleware.test.ts` (13 tests: 10 `requireAdmin`, 3 `requireUser`), `admin-dashboard-summary.test.ts` (6 tests), `store-metrics-endpoint.integration.test.ts` (9 tests), `admin-platform-gate-scope.test.ts` (4 tests), `admin-routes.test.ts`.
- Database (pgTAP): `supabase/tests/dashboard_summary.test.sql` (11 assertions).
- Deleted / renamed / moved / weakened tests: **None**.

## Blocked / Assumptions / Not Verified
- **Not verified — Local Supabase / pgTAP / Snapshot rebuild:** `pnpm db:rebuild`, `supabase start`, `pnpm exec supabase test db`, and `supabase/schema.snapshot.txt` regeneration were NOT run locally because another agent uses the local stack; coordinator runs them after merging.
- **Not verified — Live `api-integration`:** Only the 4 mocked SHL `api-server` test files ran offline (with in-memory dummy `SUPABASE_*` / `SESSION_SECRET` env vars for `tests/setup.ts`); live-Supabase integration tests were not run.
- **`db-redact.test.ts` parallel load:** Timed out at 5000ms when run concurrently under default workers earlier; passes cleanly under `pnpm test:unit -- --maxWorkers=2`.
- **Windows `preinstall`:** `pnpm install --frozen-lockfile` required `C:\Program Files\Git\bin` on `PATH` for `sh -c`.

## Verification Output (After Final Code & Test Commits)
- `pnpm run typecheck`:
```text
Scope: 5 of 12 workspace projects
artifacts/supabase-types typecheck: Done
scripts typecheck: Done
artifacts/mockup-sandbox typecheck: Done
artifacts/api-server typecheck: Done
artifacts/store typecheck: Done
```
- `pnpm test:unit -- --maxWorkers=2`:
```text
 Test Files  88 passed (88)
      Tests  879 passed (879)
   Duration  96.75s
```
- `pnpm run audit:invariants`: `All invariant checks passed.` (31/31 checks `0 total, 0 new`)
- `pnpm run docs:index:check`: `All indexes current.`
- Mocked SHL `api-server` Vitest suites (`--project api-integration` with dummy env):
```text
 ✓  api-integration  tests/auth-middleware.test.ts (13 tests) 49ms
 ✓  api-integration  tests/admin-dashboard-summary.test.ts (6 tests) 232ms
 ✓  api-integration  tests/store-metrics-endpoint.integration.test.ts (9 tests) 323ms
 ✓  api-integration  tests/admin-platform-gate-scope.test.ts (4 tests) 3737ms
 Test Files  4 passed (4) | Tests  32 passed (32)
```
