# Design note — Reproducible database S3b (a database per CI run)

Spec: `docs/tasks/reproducible-database.md` (§2 S3b, §6, §7).
Branch: `feat/reproducible-database-s3b` · Date: 2026-12-06.

## 1. Goal & gate check

Move `.github/workflows/test.yml`'s `integration-e2e` job off the shared hosted Supabase test
project (`jcvsnoiacrknzejouxah`, `ap-south-1`) onto a fresh local Supabase stack started inside
the job, and remove `concurrency: supabase-test-project`.

- **S3a gate met:** `Schema Replay` has been green on 8+ consecutive PRs and pushes to `main`
  (spec §6 requires 5 consecutive PRs). Latest `main` runs: `47658807844` (2m 48s), `47658402487`
  (2m 27s).
- **Why S3b before Shared Multi-Tenancy T0:** `docs/archive/tasks/shared-multi-tenancy.md` explicitly
  starts after S3a and S3b. Without S3b, every schema/RLS PR queues on one hosted database that
  does not yet have the PR's migrations.
- **Benchmark to measure against (§6):** spec baseline `6 min 23 s` (run `46183269191`); recent
  `main` `Test` runs: `8 min 04 s` (`47658807707`) and `6 min 06 s` (`47658402490`).

## 2. Exact changes

### 2.1 Runner & Node version (`.github/workflows/test.yml`)

- **Remove `container: { image: mcr.microsoft.com/playwright:v1.60.0-noble }`** from
  `integration-e2e` and run directly on `runs-on: ubuntu-24.04`.
  - *Ordinary flow:* `pnpm exec supabase start` needs the host Docker daemon; GitHub Actions
    `container:` jobs do not mount `/var/run/docker.sock` or ship the Docker CLI. Running on the
    host `ubuntu-24.04` runner gives native Docker (same as `schema-replay.yml`).
  - *Intersection with earlier decisions:* `test.yml:67-72` used the Playwright container to avoid
    `playwright install --with-deps` slowness (45–270s) and required manual lockstep with
    `@playwright/test` in `pnpm-lock.yaml`. On `ubuntu-24.04`, we install only Chromium
    (`pnpm --filter @workspace/store exec playwright install --with-deps chromium`) and cache
    `~/.cache/ms-playwright` keyed on `hashFiles('pnpm-lock.yaml')` (running
    `playwright install-deps chromium` on cache hit). This eliminates the Docker tag sync hazard
    and avoids downloading Chromium on cache hits.
- **Bump `node-version` from `22` to `24`** in `integration-e2e` to match `unit`, `schema-replay`,
  and `AGENTS.md` ("Node 24").

### 2.2 Concurrency & job identity

- **Remove `concurrency: { group: supabase-test-project, cancel-in-progress: false }`** (§6).
  - *Ordinary flow:* each workflow run owns an isolated local Supabase stack; parallel PRs can no
    longer collide on fixtures.
  - *Intersection with earlier decisions:* keep the job ID `integration-e2e` and the `changes`
    docs-only skip unchanged so the `main` branch-protection ruleset continues to match.
    Optionally, per-PR `cancel-in-progress` is *not* added yet to follow §6 literally ("the
    `concurrency` group removed").

### 2.3 Local Supabase startup & environment wiring

- **Supabase CLI version:** use `pnpm exec supabase` (pinned `3.4.0` in `package.json` /
  `pnpm-lock.yaml`), matching `scripts/db/rebuild.mjs` and `schema-replay.yml` rather than
  `supabase/setup-cli` (deviation from spec §7, already established and accepted in S3a).
- **Start command:** reuse the exact service exclusion list from `scripts/db/rebuild.mjs:12`:
  ```bash
  pnpm exec supabase start --workdir . -x realtime -x imgproxy -x mailpit -x postgres-meta -x studio -x edge-runtime -x logflare -x vector -x supavisor
  pnpm exec supabase db reset --workdir . --no-seed
  ```
  Auth (GoTrue), PostgREST, Storage, Kong, and Postgres remain enabled — everything `api-server`,
  `store`, and E2E use.
- **Zero repo secrets needed in `integration-e2e`:**
  - Parse `API_URL`, `ANON_KEY`, `SERVICE_ROLE_KEY` from `pnpm exec supabase status --workdir . -o env`,
    verify `API_URL` host is `127.0.0.1` or `localhost`, and export `SUPABASE_URL`,
    `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `VITE_SUPABASE_URL`,
    `VITE_SUPABASE_ANON_KEY` to `$GITHUB_ENV` (masking keys with `::add-mask::`).
  - Generate an ephemeral `SESSION_SECRET` with `openssl rand -hex 32` (masked with `::add-mask::`),
    matching `scripts/db/api-tests.mjs:97`.
  - *Ordinary flow:* `seed:test`, `api-server`, Vitest (`api-integration`, `env-validation`,
    `vitest.config.serial.ts`), `store` Vite dev server, and Playwright (`counter-sale.spec.ts`
    reads `process.env.SUPABASE_URL` and `process.env.SUPABASE_SERVICE_ROLE_KEY`) all talk to the
    local stack.
  - *Intersection with earlier decisions:* `sec005-007-p2` skips its live control-plane check when
    control-plane env vars are absent (same as `schema-replay`, which already passes). Keep
    `SEC001_FIXED`, `P1_FIXED`, `P2_FIXED`, `OTP_VERIFY_FIXED` set to `"1"`.

### 2.4 Standing test users for serial API tests & Playwright E2E

- **Promote both standing test users after API server starts** (via local `mock-otp` →
  `auth/otp/verify` → `docker exec supabase_db_ecommerce-latest psql`):
  1. `+994550000001` → `role = 'admin'` (required by serial API tests and
     `artifacts/store/tests/helpers/admin-auth.ts:34`).
  2. `+994550000002` → `role = 'staff'` (required by `artifacts/store/tests/e2e/auth.setup.ts:11`
     and `artifacts/store/tests/e2e/staff-access.spec.ts:7` via `admin-auth.ts:54`).
- *Ordinary flow:* fresh local DB has no pre-existing users; without promoting `+994550000002` to
  `staff`, `auth.setup.ts`'s `loginAsStaff` fails because `staff` is never created by `seed:test`.
- *Intersection with earlier decisions:* `scripts/db/api-tests.mjs:147-148` forbids creating
  bypass-phone admins/staff in `seed:test` or on any hosted DB. Keeping promotion inside the
  local-only CI bootstrap step (asserting `127.0.0.1`/`localhost` first) preserves that invariant.

### 2.5 Worker count & helper script

- **API integration Vitest workers:** change `--maxWorkers=8 --minWorkers=4` to
  `--maxWorkers=2 --minWorkers=1` (matching `scripts/db/api-tests.mjs:11`), because local Docker
  Postgres + PostgREST + Express share the 4-vCPU runner instead of waiting on Mumbai RTT.
- **No new file over 200 lines:** keep the local-stack bootstrap concise — either a small helper
  script `scripts/db/ci-bootstrap-local.mjs` (~60–80 lines) or inline bash steps in `test.yml`.
  A small helper script is preferred so `::add-mask::`, host verification, and standing admin/staff
  promotion are readable and maintainable without brittle shell quoting.

## 3. Verification plan

1. Push PR to GitHub and verify all CI jobs pass: `invariants`, `unit`, `schema-replay`, and
   `integration-e2e` (component tests, `api-integration`, `env-validation`, serial tests, and full
   Playwright E2E suite).
2. Confirm in `integration-e2e` logs that:
   - `SUPABASE_URL` points to `http://127.0.0.1:...` (never `jcvsnoiacrknzejouxah`);
   - zero new test skips appear beyond the known 4 `coupons.test.ts` + 1 control-plane check;
   - wall-clock job duration is recorded and compared against the `6 min 23 s` spec baseline.
3. Run locally before pushing: `pnpm run typecheck`, `pnpm test:unit`, `pnpm run audit:invariants`,
   `pnpm run docs:index`.
4. Record real command output and CI run links/timings in `docs/audits/reproducible-database-notes.md`.

## 4. Blocked / Assumptions / Not verified

- **Assumptions:**
  - `ubuntu-24.04` GitHub-hosted runners have Docker running and enough disk/RAM for the excluded
    local Supabase stack + Node 24 + Vite + Playwright Chromium (already proven for the Supabase
    stack + API tests by `schema-replay.yml` on `ubuntu-latest`).
  - No E2E test depends on Realtime, Mailpit, or any unseeded row present only on
    `jcvsnoiacrknzejouxah`. (Checked via `git grep` across `artifacts/store/tests/e2e/` and
    `artifacts/store/tests/helpers/admin-auth.ts`.)
- **Not verified yet:**
  - Actual wall-clock time of `integration-e2e` on `ubuntu-24.04` with cached Chromium vs. cold
    cache (will be measured on the S3b PR).
  - Whether `test:ct:ci` (Playwright component tests) passes identically on `ubuntu-24.04` with
    `playwright install --with-deps chromium` (will be verified on the S3b PR).
- **Blocked:** None.

## 5. Tests deleted, renamed, moved or weakened

None.

## 6. Command output (design-note prep)

- `gh run list -b main -L 6 --json name,conclusion,databaseId,createdAt,updatedAt`:
  - `Test` (`47658807707`): `success`, `2026-12-06T14:05:59Z` → `14:14:03Z` (8m 04s)
  - `Schema Replay` (`47658807844`): `success`, `2026-12-06T14:05:59Z` → `14:08:47Z` (2m 48s)
  - `Test` (`47658402490`): `success`, `2026-12-06T14:01:53Z` → `14:07:59Z` (6m 06s)
  - `Schema Replay` (`47658402487`): `success`, `2026-12-06T14:01:53Z` → `14:04:20Z` (2m 27s)
