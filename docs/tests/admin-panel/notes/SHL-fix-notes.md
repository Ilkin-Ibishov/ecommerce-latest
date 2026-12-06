# SHL (Shell & Shared Infrastructure) — Wave 1 Fix Notes

Branch: `fix/admin-shl-ch` (base `claude/magaza-admin-panel-issues-dec719`)

## Commits on Branch
- `f6cbc78` — `fix(shl): scope admin platform-status gate to /admin routes (API-012)`
- `a8803c4` — `fix(shl): support deps, fetcher updates, refetch, and error/loading states in admin list primitives (SHL-003, SHL-001, SHL-004)`
- `3fa28b1` — `fix(shl): handle admin session expiry, 401/403 separation, and resilient logout (SHL-007, SHL-004)`
- `245e058` — `fix(shl): keep AdminLayout auth subscription stable across locale changes (SHL-007)`
- `f1062f0` — `fix(shl): aggregate dashboard and store-metrics revenue in Postgres excluding cancelled and refused orders (SHL-005, SHL-006, SHL-004)`
- `7e0b7f6` — `fix(shl): preserve User index signature and return 500 on auth/profile DB errors in requireAdmin (SHL-007, SHL-004)` *(replaced WIP commit `963147d`)*
- `d2555b4` — `test(shl): add offline unit tests for shared admin toast error helpers (SHL-004)`

## Tasks Fixed
- **API-012** (`Status: fixed`) — Scoped the platform-status middleware in `artifacts/api-server/src/routes/admin/index.ts` to `router.use("/admin", ...)` so routers mounted after `adminRouter` in `routes/index.ts` do not inherit the `admin_read` / `admin_write` gate. (Storefront write routes themselves are outside SHL ownership.)
- **SHL-003** (`Status: fixed`) — Updated `artifacts/store/src/lib/hooks/useAdminList.ts` to support explicit `deps` (with automatic reset to page 1), honor `fetcher` identity changes when `deps` is omitted, expose `refetch()`, and clamp out-of-range page numbers. (Per-page adoption in `UsersPage`, `BrandsPage`, `OrdersPage`, and `AuditPage` is owned by the respective area rounds.)
- **SHL-005** (`Status: fixed`) — Added SQL aggregation RPCs `get_dashboard_summary` and `get_store_metrics_orders` (`supabase/migrations/20261205120000_dashboard_summary_rpc.sql`) excluding `cancelled` and `refused_at_delivery` orders from revenue, AOV (`revenue_order_count`), daily revenue chart, top products, and revenue by category while retaining all statuses in `order_count` and `cancelled_count`; wired `GET /admin/dashboard/summary`, `/api/store-metrics`, and `DashboardPage.tsx`.
- **SHL-006** (`Status: fixed`) — Replaced unbounded browser queries and large `order_items.in("order_id", ...)` query strings on Dashboard and `/api/store-metrics` with single-call Postgres aggregation RPCs (`get_dashboard_summary`, `get_store_metrics_orders`), avoiding PostgREST's 1000-row `max_rows` cap. *(Note: the `AuditPage.tsx` action-dropdown part belongs to the `CNT` round per `FIX-PLAN.md`.)*
- **SHL-007** (`Status: fixed`) — Added `onAuthStateChange` and `ADMIN_UNAUTHORIZED_EVENT` handling in `AdminLayout.tsx` (kept stable across locale changes via `tRef`), separated `"unauthenticated"` / `"not_staff"` / `"error"` states, made `handleSignOut` resilient in `try/finally`, updated `adminFetch`/`adminJson` (omit empty `Bearer `, handle 401 sign-out, throw `AdminApiError` without leaking raw `SyntaxError`), and updated `requireAdmin.ts` to return 401 on missing/invalid tokens, 403 on non-admin or missing `users` row (`PGRST116`), and 500 on auth-service 5xx or profile DB query errors while preserving `req.user`'s `{ id: string; [k: string]: unknown }` index signature via `{ ...user, id: user.id }`.

## Tasks Left Open
- **SHL-001** (`Status: open`, `## Progress` added) — Shared list primitives (`useAdminList`, `DataTable`, `Pagination`, `SearchInput`, `SortableHeader`) are updated and backward compatible; area list pages still adopt them in `CAT`, `ORD`, `STK`, and `CNT`.
- **SHL-004** (`Status: open`, `## Progress` added) — Shared error infrastructure (`toastAdminError`, `toastAdminSuccess`, `AdminApiError` in `adminJson`, `DataTable` `error`/`onRetry`, `DashboardPage` error banner + retry + toast, `requireAdmin` 500 on DB/auth-service errors) is in place; migrating the remaining per-page `await adminFetch(...)` and `alert(...)` calls belongs to the area rounds.

## WIP `requireAdmin.ts` Review (`963147d`)
- `963147d` changed `req.user = user;` to `req.user = { ...user, id: user.id };`. TypeScript requires that spread because `@supabase/supabase-js` `User` lacks a `[k: string]: unknown` index signature required by `artifacts/api-server/src/types/express.d.ts` (`TS2322`).
- Finished `requireAdmin.ts` under SHL-007/SHL-004 by also distinguishing `PGRST116` (no `public.users` row → 403 `Forbidden`) from database/network `profileError` (→ 500 `Internal server error`), and distinguishing transient `auth.getUser()` 5xx / `AuthRetryableFetchError` (→ 500 `Internal server error`, avoiding spurious sign-outs) from invalid/expired tokens (→ 401 `Invalid token`).
- Reset `963147d` via `git reset --soft HEAD~1` and committed cleanly as `7e0b7f6`.

## Migrations Added
- `supabase/migrations/20261205120000_dashboard_summary_rpc.sql` (added in `f1062f0`)
  - Audited against `supabase/AGENTS.md` and `supabase/schema.snapshot.txt`:
    - Timestamped single-concern migration; no `IF EXISTS` / `IF NOT EXISTS` in DDL; no `pg_*` / `information_schema` skip checks.
    - Both `public.get_store_metrics_orders(timestamptz, timestamptz)` and `public.get_dashboard_summary(timestamptz, timestamptz, timestamptz, timestamptz)` are `SECURITY INVOKER` with `SET search_path = public`.
    - `REVOKE ALL ... FROM PUBLIC, anon, authenticated` and `GRANT EXECUTE ... TO service_role` on both functions (prevents signed-in shoppers holding `authenticated` from invoking admin/store-metrics RPCs).
    - All referenced table/column/enum identifiers (`orders`, `order_items`, `order_status`, `users`, `coupon_usages`, `products`, `product_categories`, `category_translations`, `product_translations`, `product_images`) verified against `supabase/schema.snapshot.txt`.
  - pgTAP test added: `supabase/tests/dashboard_summary.test.sql` (10 assertions covering privilege checks, exclusion of `cancelled` and `refused_at_delivery`, and >1000-order aggregation without PostgREST truncation).

## Tests Added / Changed
- Added in prior SHL commits on branch:
  - `artifacts/api-server/tests/admin-platform-gate-scope.test.ts` (4 tests — API-012)
  - `artifacts/store/src/__tests__/use-admin-list.test.ts` (6 tests — SHL-003, SHL-001, SHL-004)
  - `artifacts/store/src/__tests__/admin-session-expiry.test.ts` (7 tests — SHL-007, SHL-004)
  - `artifacts/store/src/__tests__/dashboard-revenue.test.ts` (5 tests — SHL-005, SHL-006, SHL-004)
  - `artifacts/api-server/tests/admin-dashboard-summary.test.ts` (6 tests — SHL-005, SHL-006)
  - `supabase/tests/dashboard_summary.test.sql` (10 pgTAP assertions — SHL-005, SHL-006)
- Changed in prior SHL commits on branch:
  - `artifacts/api-server/tests/auth-middleware.test.ts` (updated for 401/403 separation — SHL-007)
  - `artifacts/api-server/tests/store-metrics-endpoint.integration.test.ts` (updated for `get_store_metrics_orders` RPC — SHL-005, SHL-006)
  - `artifacts/api-server/tests/admin-routes.test.ts` (updated for dashboard route — SHL-005/006)
- Added / changed in this finishing pass:
  - Changed `artifacts/api-server/tests/auth-middleware.test.ts` (`7e0b7f6`): added 3 `requireAdmin` tests covering non-`PGRST116` profile query DB error → 500, `PGRST116` missing profile row → 403, and transient auth 5xx → 500 (11 total tests in file).
  - Added `artifacts/store/src/__tests__/admin-toast-error.test.ts` (`d2555b4`): 4 offline unit tests covering `toastAdminError` (401 → `Admin.Counter.sessionExpired`, `TypeError` → `Admin.Common.networkError`, API error message vs `SyntaxError` fallback) and `toastAdminSuccess`.
- Deleted / renamed / moved / weakened tests: **None**.

## Blocked / Assumptions / Not Verified
- **Not verified — Local Supabase / pgTAP / Snapshot rebuild:** `pnpm db:rebuild`, `supabase start`, `pnpm exec supabase test db` (including `supabase/tests/dashboard_summary.test.sql`), and updating `supabase/schema.snapshot.txt` were **not** run here because another agent is using the local Supabase stack. The coordinator runs `pnpm db:rebuild` and pgTAP tests after merging.
- **Not verified — Live `api-integration` & `env-validation` against real Supabase:** No live Supabase server or `.env` was used. The 4 mocked SHL `api-server` test files (`auth-middleware.test.ts`, `admin-dashboard-summary.test.ts`, `store-metrics-endpoint.integration.test.ts`, `admin-platform-gate-scope.test.ts`) were run offline via `--project api-integration` with in-memory dummy `SUPABASE_*` / `SESSION_SECRET` env vars to satisfy `tests/setup.ts`. The rest of `api-integration` was not run.
- **Windows shell note for `pnpm install`:** Root `preinstall` invokes `sh -c ...`, which required adding `C:\Program Files\Git\bin` to `PATH` in PowerShell so `pnpm install --frozen-lockfile` succeeded cleanly.
- **`db-redact.test.ts` parallel load timeout:** Under full concurrent load (parallel commands + default Vitest workers), `src/__tests__/db-redact.test.ts` timed out at `5000ms` (`1 failed | 85 passed`). Rerun cleanly with `pnpm test:unit -- --maxWorkers=2` (`86 passed (86)` / `876 passed (876)`).

## Verification Command Output (After Final Code & Test Commits)

### `pnpm run typecheck`
```text
> workspace@0.0.0 typecheck C:\Users\user\.gemini\antigravity\worktrees\11751c33-9a77-4588-a417-32900fc3ae8e\subagent-SHL-Wave-1-Finisher-self-761d9285
> pnpm run typecheck:libs && pnpm -r --filter "./artifacts/**" --filter "./scripts" --if-present run typecheck


> workspace@0.0.0 typecheck:libs C:\Users\user\.gemini\antigravity\worktrees\11751c33-9a77-4588-a417-32900fc3ae8e\subagent-SHL-Wave-1-Finisher-self-761d9285
> tsc --build

Scope: 5 of 12 workspace projects
artifacts/mockup-sandbox typecheck$ tsc -p tsconfig.json --noEmit
artifacts/supabase-types typecheck$ tsc -p tsconfig.json --noEmit
scripts typecheck$ tsc -p tsconfig.json --noEmit
artifacts/supabase-types typecheck: Done
scripts typecheck: Done
artifacts/mockup-sandbox typecheck: Done
artifacts/api-server typecheck$ tsc -p tsconfig.json --noEmit
artifacts/store typecheck$ tsc -p tsconfig.json --noEmit
artifacts/api-server typecheck: Done
artifacts/store typecheck: Done
```

### `pnpm test:unit -- --maxWorkers=2`
```text
> workspace@0.0.0 test:unit C:\Users\user\.gemini\antigravity\worktrees\11751c33-9a77-4588-a417-32900fc3ae8e\subagent-SHL-Wave-1-Finisher-self-761d9285
> vitest --run --project store-unit --project env-validation "--maxWorkers=2"

 ✓  store-unit  src/__tests__/db-redact.test.ts (4 tests) 3466ms
 ...
 ✓  store-unit  src/__tests__/dashboard-revenue.test.ts (5 tests) 825ms
 ✓  store-unit  src/__tests__/admin-session-expiry.test.ts (7 tests) 916ms
 ✓  store-unit  src/__tests__/use-admin-list.test.ts (6 tests) 500ms
 ✓  store-unit  src/__tests__/admin-toast-error.test.ts (4 tests) 30ms

 Test Files  86 passed (86)
      Tests  876 passed (876)
   Start at  10:33:39
   Duration  84.03s (transform 3.95s, setup 0ms, collect 23.77s, tests 32.20s, environment 31.76s, prepare 35.41s)
```

### `pnpm run audit:invariants`
```text
> workspace@0.0.0 audit:invariants C:\Users\user\.gemini\antigravity\worktrees\11751c33-9a77-4588-a417-32900fc3ae8e\subagent-SHL-Wave-1-Finisher-self-761d9285
> node scripts/audit/check-invariants.mjs

ok    ledger-only-stock-writes         0 total, 0 new
ok    rls-on-new-tables                0 total, 0 new
ok    no-silent-skips-in-migrations    0 total, 0 new
ok    no-has-variants-flag             0 total, 0 new
ok    no-customer-industry-naming      0 total, 0 new
ok    reservations-are-not-movements   0 total, 0 new
ok    on-hand-repair-setting-isolation 0 total, 0 new
ok    no-direct-variant-costs-writes   0 total, 0 new
ok    no-cost-column-on-staff-tables   0 total, 0 new
ok    no-private-columns-on-anon-grants 0 total, 0 new
ok    no-expected-quantity-on-staff-endpoints 0 total, 0 new
ok    security-definer-service-role-privileges 0 total, 0 new
ok    no-client-insert-policy-on-stock-movements 0 total, 0 new
ok    stocktake-mutations-check-draft-status 0 total, 0 new
ok    no-on-hand-reads-on-storefront   0 total, 0 new
ok    no-sensitive-columns-in-exposed-views 0 total, 0 new
ok    no-client-writes-on-counter-sale-payments 0 total, 0 new
ok    post-counter-sale-writes-payments 0 total, 0 new
ok    no-non-tracked-variant-movements 0 total, 0 new
ok    signals-have-one-derivation      0 total, 0 new
ok    no-undispatched-notification-type 0 total, 0 new
ok    i18n-keys-exist-in-dictionaries  0 total, 0 new
ok    no-auth-metadata-role-reads      0 total, 0 new
ok    role-written-only-by-users-route 0 total, 0 new
ok    m4b-no-functions-on-stock-or-sales 0 total, 0 new
ok    no-client-grants-on-admin-inbox-seen 0 total, 0 new
ok    delivery-fee-azn-writers         0 total, 0 new
ok    total-azn-writers                0 total, 0 new
ok    no-coalesce-delivery-fee         0 total, 0 new
ok    delivery-fee-single-source       0 total, 0 new
ok    orders-status-writers            0 total, 0 new

All invariant checks passed.
```

### `pnpm run docs:index:check`
```text
> workspace@0.0.0 docs:index:check C:\Users\user\.gemini\antigravity\worktrees\11751c33-9a77-4588-a417-32900fc3ae8e\subagent-SHL-Wave-1-Finisher-self-761d9285
> node scripts/docs/build-index.mjs --check

ok    docs/audits/INDEX.md (12 files)
ok    docs/tasks/INDEX.md (15 files)
ok    docs/planning/INDEX.md (1 files)
ok    docs/design-notes/INDEX.md (5 files)
ok    prompts/INDEX.md (22 files)
ok    docs/archive/status/INDEX.md (16 files)
ok    docs/archive/tasks/INDEX.md (13 files)
ok    docs/archive/design-notes/INDEX.md (8 files)
ok    docs/archive/audits/INDEX.md (43 files)
ok    docs/archive/prompts/INDEX.md (44 files)
ok    docs/archive/planning/INDEX.md (3 files)

All indexes current.
```

### Mocked SHL `api-server` Vitest Suites (offline, stubbed env)
```text
$env:SUPABASE_URL="http://127.0.0.1:54321"; $env:SUPABASE_ANON_KEY="test-anon-key"; $env:SUPABASE_SERVICE_ROLE_KEY="test-service-role-key"; $env:SESSION_SECRET="0123456789abcdef0123456789abcdef"; pnpm exec vitest run --project api-integration artifacts/api-server/tests/auth-middleware.test.ts artifacts/api-server/tests/admin-platform-gate-scope.test.ts artifacts/api-server/tests/admin-dashboard-summary.test.ts artifacts/api-server/tests/store-metrics-endpoint.integration.test.ts

 ✓  api-integration  tests/auth-middleware.test.ts (11 tests) 37ms
 ✓  api-integration  tests/admin-dashboard-summary.test.ts (6 tests) 151ms
 ✓  api-integration  tests/store-metrics-endpoint.integration.test.ts (9 tests) 275ms
 ✓  api-integration  tests/admin-platform-gate-scope.test.ts (4 tests) 1925ms

 Test Files  4 passed (4)
      Tests  30 passed (30)
   Start at  10:35:15
   Duration  4.21s (transform 1.46s, setup 314ms, collect 3.29s, tests 2.39s, environment 2ms, prepare 2.05s)
```
