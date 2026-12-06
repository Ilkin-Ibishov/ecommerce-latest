# Reproducible database: `pnpm db:rebuild` — notes

Design: sections 9.3-9.5 of `docs/design-notes/reproducible-database-s3a.md`. Prompt:
`prompts/reproducible-database-s3a-4.md`. Written by the orchestrator, who ran every command below.
The AGY builder wrote the code (`e650324`, `a9af68c`, `12fb6b4`) and no notes.

## What changed (round 4, 2026-12-01)

- **Control plane:** the nine migrations moved to `supabase/control-plane/supabase/migrations/`, beside
  a small `config.jsonc` with its own ports. Git reports nine `R100` renames.
- **`scripts/db/rebuild.mjs`** (184 lines) and `pnpm db:rebuild [--check]`. For each chain it starts the
  database, resets it, reads `catalog.sql`, runs `migration up` (which must apply nothing), reads the
  catalog again (it must be equal), and writes or checks the snapshot. The store chain then runs pgTAP
  and the anon probe. Design section 9.5 also describes an API step, which is not written yet.
- **Snapshots:** `supabase/schema.snapshot.txt` (3490 lines, 1076 rows, the same count as the catalog
  before) and `supabase/control-plane/schema.snapshot.txt` (242 lines, 241 rows). Both are generated,
  so the 200-line rule does not apply.

## Findings

**All four findings below are fixed in [round 5](#round-5--the-api-step-silent-skips-and-the-ci-job-2026-12-01).**

**The skip-notice check does not work (proof c, FAIL).** The script searches the reset output for
`skipping`. The CLI never prints Postgres's notices, so a migration with
`create table if not exists public.products (id uuid)` did nothing and the run passed. Spec §5.1
requires this check. Tried with that migration in place: `--debug`, `--log-level all`,
`--output-format stream-json` and `--output-format text` all gave exit 0 and no notice. The server log
has skip notices, but the ones found come from the image's own startup scripts. **Fix, round 5:**
remove the text search, and make the invariant checker reject `IF [NOT] EXISTS` in the new chains.
No migration in either chain uses it in DDL today. Part 3 of the main notes names the same pattern as
the likely cause of the weaker receipt policy.

**Three smaller defects, found by reading the script,** also for round 5:
1. A CLI command killed by a signal has no exit status. If Node also reports no error, the script counts
   it as success.
2. A failed `supabase stop` for the control plane is ignored.
3. If `status` gives no API URL or key, the message does not say to run `supabase stop` and try again.

## Tests touched

None deleted, renamed or skipped. In `sec007-control-plane-migration-structure.test.ts` and
`sec005-007-p2.integration.test.ts`, only the folder changed: the path, and the messages and comments
that name it. No assertion changed. Both files, run with dummy values and no database:
```
before the move       files 2 {"passed":9,"skipped":3}
after the move        files 2 {"passed":9,"skipped":3}   same status for every test
with a wrong folder   files 2 {"passed":2,"skipped":4,"failed":6}
```
With the wrong folder, the six `sec007` tests fail, and the structural test in `sec005-007-p2` changes
from passed to **skipped**. A failure count alone would miss that one.

## Proofs

Each check was broken once. After each proof, the changed files were restored and the tree was clean.
"Copy" means the committed script with the named text replaced, run from a temporary folder: some
checks cannot fail without it, and the store-only copies skip the control plane. The proof script also
checks the exit code and the expected message, and that the control plane is not left running.

Limits:
- e2 and e3 print the snapshot difference and then continue, because the copy ignores that result.
- In e3 the sale reaches the function as `anon` and is refused by its own check (`ST024`). The probe
  correctly treats any code other than `42501` as a failure.
- In d, the 009 assertion does not stop a later table without RLS. Only the snapshot difference shows it.
- Not broken: an API that does not answer, and a failed `supabase stop`.

Local folders are shortened to `<repo>` and `<temp>`. Cut lines are marked.

```
PASS  0 unchanged: --check passes  [exit=0, 50s, control plane running after: false]
    Control plane: starting...
    Control plane: resetting database...
    Control plane: reading catalog...
    Control plane: verifying migration up...
    Control plane: checking snapshot...
    Control plane: stopping...
    Store: starting...
    Store: resetting database...
    Store: reading catalog...
    Store: verifying migration up...
    … 1 lines cut …
    Store: running pgTAP tests...
    Files=8, Tests=90,  0 wallclock secs ( 0.03 usr  0.02 sys +  0.05 cusr  0.02 csys =  0.12 CPU)
    Store: running anon probe...
    To stop the store stack: pnpm exec supabase stop

PASS  g unknown flag  [exit=2, 0s, control plane running after: false]
    Usage: node scripts/db/rebuild.mjs [--check]

PASS  a1 both snapshots changed: one run reports both  [exit=1, 50s, control plane running after: false]
    Control plane: starting...
    Control plane: resetting database...
    Control plane: reading catalog...
    Control plane: verifying migration up...
    Control plane: checking snapshot...
    diff --git a/supabase/control-plane/schema.snapshot.txt "b/<temp>/db-rebuild-yHWpnA\\snapshot.txt"
    index f2885f4..ca2782b 100644
    --- a/supabase/control-plane/schema.snapshot.txt
    +++ "b/<temp>/db-rebuild-yHWpnA\\snapshot.txt"
    @@ -2 +1,0 @@
    -zz changed line
    
    run pnpm db:rebuild and commit the snapshot
    Control plane: stopping...
    Store: starting...
    Store: resetting database...
    Store: reading catalog...
    Store: verifying migration up...
    Store: checking snapshot...
    diff --git a/supabase/schema.snapshot.txt "b/<temp>/db-rebuild-c0ViJG\\snapshot.txt"
    index 606f7cb..c05d85f 100644
    --- a/supabase/schema.snapshot.txt
    … 1 lines cut …
    @@ -2 +1,0 @@
    -zz changed line
    
    run pnpm db:rebuild and commit the snapshot

PASS  a2 both snapshots missing  [exit=1, 53s, control plane running after: false]
    Control plane: starting...
    Control plane: resetting database...
    Control plane: reading catalog...
    Control plane: verifying migration up...
    Control plane: checking snapshot...
    diff --git "a/<temp>/db-rebuild-BkAhT9\\snapshot.txt" "b/<temp>/db-rebuild-BkAhT9\\snapshot.txt"
    new file mode 100644
    index 0000000..ca2782b
    … 121 lines cut …
    +column | categories.slug | text not null
    +column | category_translations.category_id | uuid not null
    +column | category_translations.id | uuid not null default gen_random_uuid()
    run pnpm db:rebuild and commit the snapshot

PASS  b store migration without its snapshot (store-only copy)  [exit=1, 28s, control plane running after: false]
    Control plane: stopping...
    Store: starting...
    Store: resetting database...
    Store: reading catalog...
    Store: verifying migration up...
    Store: checking snapshot...
    diff --git a/supabase/schema.snapshot.txt "b/<temp>/db-rebuild-5DT3iD\\snapshot.txt"
    index c05d85f..9c36548 100644
    --- a/supabase/schema.snapshot.txt
    +++ "b/<temp>/db-rebuild-5DT3iD\\snapshot.txt"
    @@ -263,0 +264 @@ column | products.updated_at | timestamp with time zone not null default now()
    +column | products.zz_probe | integer
    
    run pnpm db:rebuild and commit the snapshot

FAIL  c skipped object (store-only copy)  [exit=0, 42s, control plane running after: false]
    Control plane: stopping...
    Store: starting...
    Store: resetting database...
    Store: reading catalog...
    Store: verifying migration up...
    Store: checking snapshot...
    Store: running pgTAP tests...
    Files=8, Tests=90,  0 wallclock secs ( 0.06 usr  0.03 sys +  0.09 cusr  0.06 csys =  0.24 CPU)
    Store: running anon probe...
    To stop the store stack: pnpm exec supabase stop

PASS  d control-plane table without RLS (control-plane-only copy)  [exit=1, 36s, control plane running after: false]
    Control plane: starting...
    Control plane: resetting database...
    Control plane: reading catalog...
    Control plane: verifying migration up...
    Control plane: checking snapshot...
    diff --git a/supabase/control-plane/schema.snapshot.txt "b/<temp>/db-rebuild-IFnWNo\\snapshot.txt"
    index ca2782b..5f2d84a 100644
    --- a/supabase/control-plane/schema.snapshot.txt
    +++ "b/<temp>/db-rebuild-IFnWNo\\snapshot.txt"
    @@ -115,0 +116 @@ column | subscription_plans.updated_at | timestamp with time zone not null defau
    … 4 lines cut …
    +table | zz_probe | rls=false forced=false replica=d
    
    run pnpm db:rebuild and commit the snapshot
    Control plane: stopping...

PASS  j control-plane reset fails: it is still stopped  [exit=1, 32s, control plane running after: false]
    Control plane: starting...
    Control plane: resetting database...
    Control plane: stopping...
    {"target":{"kind":"local","host":"127.0.0.1","port":44332},"_tag":"Error","error":{"code":"MigrationApplyError","message":"ERROR: division by zero (SQLSTATE 22012)\nAt statement: 0\nselect 1 [cut]
    Target: local stack (127.0.0.1:44332)
    Resetting local database...
    Recreating database...
    Initialising schema...
    Seeding globals from roles.sql...
    Applying migration 001_phase0_schema.sql...
    Applying migration 002_store_metrics_cache.sql...
    Applying migration 003_notifications.sql...
    Applying migration 004_subscription_plans.sql...
    Applying migration 005_billing.sql...
    Applying migration 006_impersonation.sql...
    Applying migration 007_offboarding.sql...
    Applying migration 008_delivery.sql...
    Applying migration 009_assert_deny_by_default.sql...
    Applying migration 999_zz_probe.sql...
    
    Control plane reset failed or skipped

PASS  e1 anon grant: the snapshot catches it (store-only copy)  [exit=1, 29s, control plane running after: false]
    Control plane: stopping...
    Store: starting...
    Store: resetting database...
    Store: reading catalog...
    Store: verifying migration up...
    Store: checking snapshot...
    diff --git a/supabase/schema.snapshot.txt "b/<temp>/db-rebuild-Zs8mmJ\\snapshot.txt"
    index c05d85f..4113664 100644
    --- a/supabase/schema.snapshot.txt
    +++ "b/<temp>/db-rebuild-Zs8mmJ\\snapshot.txt"
    … 1 lines cut …
    -grant function | post_counter_sale(p_sale jsonb, p_payload_hash text, p_session_user uuid) | postgres:EXECUTE, service_role:EXECUTE
    +grant function | post_counter_sale(p_sale jsonb, p_payload_hash text, p_session_user uuid) | anon:EXECUTE, postgres:EXECUTE, service_role:EXECUTE
    
    run pnpm db:rebuild and commit the snapshot

PASS  e2 anon grant: pgTAP catches it (snapshot result ignored in the copy)  [exit=1, 31s, control plane running after: false]
    Control plane: stopping...
    Store: starting...
    Store: resetting database...
    Store: reading catalog...
    Store: verifying migration up...
    Store: checking snapshot...
    diff --git a/supabase/schema.snapshot.txt "b/<temp>/db-rebuild-OtAAep\\snapshot.txt"
    index c05d85f..4113664 100644
    --- a/supabase/schema.snapshot.txt
    +++ "b/<temp>/db-rebuild-OtAAep\\snapshot.txt"
    @@ -2923 +2923 @@ grant function | orders_compute_total() | anon:EXECUTE, authenticated:EXECUTE, p
    -grant function | post_counter_sale(p_sale jsonb, p_payload_hash text, p_session_user uuid) | postgres:EXECUTE, service_role:EXECUTE
    +grant function | post_counter_sale(p_sale jsonb, p_payload_hash text, p_session_user uuid) | anon:EXECUTE, postgres:EXECUTE, service_role:EXECUTE
    
    run pnpm db:rebuild and commit the snapshot
    Store: running pgTAP tests...
    <repo>/supabase/tests/default_rows.test.sql ................. ok
    <repo>/supabase/tests/goods_receipt_insert_policy.test.sql .. ok
    … 26 lines cut …
    psql:<repo>/supabase/tests/variant_cost_basis.test.sql:4: NOTICE:  extension "pgtap" already exists, skipping
    error running container: exit 1
    
    pgTAP tests failed with code 1

PASS  e3 anon grant: the probe catches it (snapshot and pgTAP ignored in the copy)  [exit=1, 36s, control plane running after: false]
    Control plane: stopping...
    Store: starting...
    Store: resetting database...
    Store: reading catalog...
    Store: verifying migration up...
    Store: checking snapshot...
    diff --git a/supabase/schema.snapshot.txt "b/<temp>/db-rebuild-2sXLa7\\snapshot.txt"
    index c05d85f..4113664 100644
    --- a/supabase/schema.snapshot.txt
    +++ "b/<temp>/db-rebuild-2sXLa7\\snapshot.txt"
    … 5 lines cut …
    Store: running pgTAP tests...
    Files=8, Tests=0 Result: PASS
    Store: running anon probe...
    post_counter_sale expected 42501, got HTTP 400 code ST024

PASS  f failing pgTAP file (store-only copy)  [exit=1, 33s, control plane running after: false]
    Control plane: stopping...
    Store: starting...
    Store: resetting database...
    Store: reading catalog...
    Store: verifying migration up...
    Store: checking snapshot...
    Store: running pgTAP tests...
    <repo>/supabase/tests/default_rows.test.sql ................. ok
    <repo>/supabase/tests/goods_receipt_insert_policy.test.sql .. ok
    <repo>/supabase/tests/negative_stock.test.sql ............... ok
    <repo>/supabase/tests/on_hand_insert_guard.test.sql ......... ok
    <repo>/supabase/tests/on_hand_repair.test.sql ............... ok
    <repo>/supabase/tests/reservations.test.sql ................. ok
    <repo>/supabase/tests/schema_security.test.sql .............. ok
    <repo>/supabase/tests/variant_cost_basis.test.sql ........... ok
    <repo>/supabase/tests/zz_probe.test.sql ..................... 
    # Failed test 1: "zz probe"
    # Looks like you failed 1 test of 1
    Failed 1/1 subtests 
    
    Test Summary Report
    -------------------
    … 13 lines cut …
    psql:<repo>/supabase/tests/zz_probe.test.sql:2: NOTICE:  extension "pgtap" already exists, skipping
    error running container: exit 1
    
    pgTAP tests failed with code 1

PASS  f2 a pgTAP file that is not run (the copy expects one more file)  [exit=1, 33s, control plane running after: false]
    Control plane: stopping...
    Store: starting...
    Store: resetting database...
    Store: reading catalog...
    Store: verifying migration up...
    Store: checking snapshot...
    Store: running pgTAP tests...
    Expected Files=9, got 8

PASS  h1 catalog differs after migration up (second read changed in the copy)  [exit=1, 31s, control plane running after: false]
    Control plane: stopping...
    Store: starting...
    Store: resetting database...
    Store: reading catalog...
    Store: verifying migration up...
    Store catalog differed after migration up

PASS  h2 pending migration (the copy resets to 20261130080000)  [exit=1, 29s, control plane running after: false]
    Control plane: stopping...
    Store: starting...
    Store: resetting database...
    Store: reading catalog...
    Store: verifying migration up...
    Store migration up applied migrations: ["<repo>/supabase\\migrations\\20261201100000_restore_default_rows.s [cut]

restoring: full run on the committed script

PASS  z unchanged: --check passes again  [exit=0, 65s, control plane running after: false]
    Control plane: starting...
    Control plane: resetting database...
    Control plane: reading catalog...
    Control plane: verifying migration up...
    Control plane: checking snapshot...
    Control plane: stopping...
    Store: starting...
    Store: resetting database...
    Store: reading catalog...
    Store: verifying migration up...
    … 1 lines cut …
    Store: running pgTAP tests...
    Files=8, Tests=90,  1 wallclock secs ( 0.05 usr  0.01 sys +  0.08 cusr  0.03 csys =  0.17 CPU)
    Store: running anon probe...
    To stop the store stack: pnpm exec supabase stop
```

## Local tiers

The builder reported exit code 0 for typecheck, unit tests and the strict invariant check. The
orchestrator's own runs on `12fb6b4`:

```
typecheck exit=0
unit exit=0
 Test Files  79 passed (79)
      Tests  805 passed (805)
invariants exit=0    (audit:invariants:strict)
All invariant checks passed.
```

## Blocked / Assumptions / Not verified

- **Blocked:** nothing in this round. The hosted project was not contacted.
- **Assumed:** the local image gives the same catalog on Linux. Only Windows has been tested.
- **Not verified:** CI does not run `db:rebuild` yet. The API tests have not run on a rebuilt database.
  Integration and E2E tests did not run locally. No control-plane project was compared with its snapshot.

# Round 5 — the API step, silent skips and the CI job (2026-12-01)

Prompts: `prompts/reproducible-database-s3a-5.md` and `…-5-fix-1.md`. Design: sections 9.5-9.7. AGY
wrote the code (`250a726`, `cc2a6bd`, `f6aabd5`, `702251b`, then `9e87569` and `65bfb09`) and no notes.
The orchestrator ran everything below, and restored two comments (`8c4bb89`).

## The API tests pass on a database built only from the repository

**Before round 5,** the orchestrator ran the API tests on a fresh local build with its own script:

| | `api-integration` + `env-validation` | serial tests |
|---|---|---|
| no admin | 1 failed, 1202 passed, 5 skipped | 8 failed, 10 passed, 7 skipped |
| with the standing admin, after another rebuild | 0 failed, 1203 passed, 5 skipped | 25 passed |

**The cause:** the hosted project has an admin, `+994550000001`, that no tracked file creates.
- The `sec005-007-p2` failure looked like a leak: a customer could read an `audit_log` row. It was not.
  As a fresh customer on the same database (rolled back), the count was 0 and `is_admin()` was false.
  By reading, the cause is that the test demotes its own user without checking for an error, and the
  database refuses to demote the last admin (`ST040`). The error itself was not captured, but the test
  passes when another admin exists.
- The serial tests sign in with that phone, so admin routes answered 403, and the setup of
  `staff-provisioning` failed.

`db:rebuild` now creates that admin in the **local** container only. It is not in the seed: the phone
has a known test code, and CI runs the seed against the hosted project.

**The finished command** (`pnpm db:rebuild --check`, the same one CI runs) gives the result in "Proofs,
`rebuild.mjs`" below: 90 pgTAP tests, 1203 passed and 5 skipped, and 25 serial tests. E2E tests do not
run there.

**The skips:** the four `coupons.test.ts` tests skip because their setup fails. They skip in `test.yml`
too, so this is older than the rebuild; the reason was not investigated. The fifth needs a live
control-plane connection.

## What changed

- **`scripts/db/api-tests.mjs`** (199 lines) is the API step: guards, seed, build, server, standing admin
  and both test runs. `--skip-api` leaves it out. It fails if too many tests skip, because **exit code
  0 is not enough**. With the server stopped, the real run 5 had 1152 passed, **56 skipped and no
  failed test**. The skip limit stopped it. The server check would also have caught that server.
- **`rebuild.mjs`** (177 lines): the three small defects from round 4 are fixed. The skip-notice search
  that could not work is gone.
- **`no-silent-skips-in-migrations`**, a new invariant, replaces that search. It forbids
  `IF [NOT] EXISTS` in the DDL of both chains, and `IF [NOT] EXISTS (SELECT … FROM <catalog>)`.
  **Limits:** it does not see `create or replace`, `to_regclass(…) is null`, dynamic SQL, a catalog that
  is not the first table, a nested `select` before the first table, or text that is hidden in other
  ways. It tracks strings one line at a time: `--` in a string that started on an earlier line still
  counts as a comment.
- **Comments cannot split a forbidden statement.** The checker now reads a one-line block comment
  without quotes or a `;` as a space. Round 3's `insert/*seed*/into` is therefore reported.
- **`.github/workflows/schema-replay.yml`** runs `pnpm db:rebuild --check`, without secrets.

## Review of round 5: what needed fixing

1. **Two tests passed with the new check switched off.** They looked for the check's name, which the
   checker prints even when it passes. Their SQL also broke another check, which made the run fail.
   Every "reports" test for the new check now needs its `FAIL … 1 total` line and the reported line.
2. **The first pattern missed 8 real forms,** such as `alter type … add value if not exists`.
3. **Failures hid output:** a failed admin step showed no server log, and when both runs failed, only
   run 5's output was shown.
4. **The fix removed two comments that the prompt required, without saying so:** the list of allowed
   skips, and the warning never to create this admin on a hosted database. The likely reason is the
   200-line limit. The orchestrator restored both. Code lines were compared before and after, ignoring
   comments and blank lines: they are the same.

**Mistakes in the orchestrator's own proof scripts,** all fixed before the final runs below:
- Two cases first reported PASS after checking only the error message, not the missing output. They now
  require the output.
- The case where both runs fail then reported FAIL, because its pattern had lost an escape. Each
  condition was checked before the script was changed, and all 22 cases were run again.
- One form case used an archived file with an impossible date.
- Messages to the owner said 24 API cases. There are **22**: 21 that break something, and one control.

## Tests touched

New: `invariant-silent-skips.test.ts` (29 tests, 192 lines). No existing test was deleted, renamed,
skipped or weakened. Unit tests went from 805 in 79 files to 834 in 80.

## Proofs, API step (local stack only)

"Copy" means `api-tests.mjs` with the named text replaced. Cases with fixed results replace the test
commands with ones that print a set line, so they test how results are read, not the tests. No `.env`
file was created or read: the guard case makes the copy look for a file that does exist. "Leaked" means
that the output contains the real anon key or service key, a JWT or an `sb_` key. `SESSION_SECRET` is
also replaced by value, but this was not tested. A child process printed the port guard's two results,
and those runs were not checked for keys. Local folders are shortened to `<repo>`:

```
PASS  control: fixed good results pass  [5s, port 5000 listeners after: 0, leaked: none]
      RESULT ok
      ✓ Seed complete: 3 products (0 variants, 0 opening movements created), 2 categories, 2 coupons upserted
      Tests  1203 passed | 5 skipped (1208)
      Tests  25 passed (25)
PASS  guard: a listed env file exists  [0s, port 5000 listeners after: 0, leaked: none]
      RESULT error: Found scripts/package.json. Remove it or run with --skip-api.
PASS  guard: not a loopback URL  [0s, port 5000 listeners after: 0, leaked: none]
      RESULT error: API_URL hostname example.invalid is neither 127.0.0.1 nor localhost
PASS  guard: port 5000 in use on 127.0.0.1
      RESULT error: Port 5000 on 127.0.0.1 is in use. Run with --skip-api.
PASS  guard: port 5000 in use on ::1
      RESULT error: Port 5000 on ::1 is in use. Run with --skip-api.
PASS  seed fails  [0s, port 5000 listeners after: 0, leaked: none]
      RESULT error: seed:test failed with exit code 3
PASS  server exits at start: the log is shown  [3s, port 5000 listeners after: 0, leaked: none]
      RESULT error: Server process exited prematurely with code 1
      --- Server log (last 40 lines) ---
      Error: Cannot find module '<repo>/artifacts\api-server\dist\zz-missing.mjs'
PASS  server never becomes healthy (the copy waits 3s)  [5s, port 5000 listeners after: 0, leaked: none]
      RESULT error: Server failed to become healthy within 30s
PASS  promotion matches no row  [5s, port 5000 listeners after: 0, leaked: none]
      RESULT error: Standing admin expected 'admin', got ''
PASS  promotion returns two rows  [5s, port 5000 listeners after: 0, leaked: none]
      RESULT error: Standing admin expected 'admin', got 'admin
PASS  sign-in fails: the server log is shown  [4s, port 5000 listeners after: 0, leaked: none]
      RESULT error: mock-otp failed with HTTP 404
      --- Server log (last 40 lines) ---
PASS  server dies before run 5, although both runs print good results  [6s, port 5000 listeners after: 0, leaked: none]
      RESULT error: API test run 5 failed: Server exited with signal SIGTERM; run 6 failed: Server exited with signal SIGTERM
PASS  run 5: a failed test, exit code 0  [5s, port 5000 listeners after: 0, leaked: none]
      RESULT error: API test run 5 failed: 1 test(s) failed
PASS  run 5: good line, exit code 1  [5s, port 5000 listeners after: 0, leaked: none]
      RESULT error: API test run 5 failed: exit code 1
PASS  run 5: one more skipped test  [5s, port 5000 listeners after: 0, leaked: none]
      RESULT error: API test run 5 failed: Skipped 6 tests (max allowed: 5)
PASS  run 5: no summary line  [5s, port 5000 listeners after: 0, leaked: none]
      RESULT error: API test run 5 failed: Missing Tests summary line
PASS  run 5: nothing passed  [5s, port 5000 listeners after: 0, leaked: none]
      RESULT error: API test run 5 failed: No tests passed
PASS  run 6: one skipped test  [5s, port 5000 listeners after: 0, leaked: none]
      RESULT error: API test run 6 failed: Skipped 1 tests (max allowed: 0)
PASS  run 6: a failed test  [5s, port 5000 listeners after: 0, leaked: none]
      RESULT error: API test run 6 failed: 1 test(s) failed
PASS  both runs fail: both outputs are shown  [5s, port 5000 listeners after: 0, leaked: none]
      RESULT error: API test run 5 failed: Missing Tests summary line; run 6 failed: Missing Tests summary line
      ZZ-RUN-5 output
      ZZ-RUN-6 output
      --- Server log (last 40 lines) ---
PASS  keys and tokens in a failing test output are hidden  [5s, port 5000 listeners after: 0, leaked: none]
      RESULT error: API test run 5 failed: Missing Tests summary line
      anon=[REDACTED_ANON_KEY]
      service=[REDACTED_SERVICE_KEY]
      jwt=[REDACTED_JWT]
      [REDACTED_KEY] [REDACTED_KEY]
PASS  real run 5 with the server dead (real tests, not a fixed result)  [34s, port 5000 listeners after: 0, leaked: none]
      RESULT error: API test run 5 failed: Skipped 56 tests (max allowed: 5); run 6 failed: Server exited with signal SIGTERM
      Tests  1152 passed | 56 skipped (1208)
      Tests  25 passed (25)
      Tests  25 passed (25)
done
```

## Proofs, `rebuild.mjs` and the checker's unit tests

A command that ends without an exit status was simulated in a copy. The failed control-plane stop ran
no control plane. The unit test lines switch off part of the checker and expect the matching tests to
fail. With the new check off, all 19 of its "reports" tests fail. The other 10 test something else.

```
PASS  usage error: --chekc  [exit=2, 0s, tree clean: true, key printed: false]
      Usage: node scripts/db/rebuild.mjs [--check] [--skip-api]
PASS  usage error: --check --check  [exit=2, 0s, tree clean: true, key printed: false]
      Usage: node scripts/db/rebuild.mjs [--check] [--skip-api]
PASS  usage error: --skip-api --check x  [exit=2, 0s, tree clean: true, key printed: false]
      Usage: node scripts/db/rebuild.mjs [--check] [--skip-api]
PASS  a failed control-plane stop fails the run (copy: the stop command exits 4)  [exit=1, 25s, tree clean: true, key printed: false]
      To stop the store stack: pnpm exec supabase stop
      Command failed with exit code 4
PASS  status without a URL or keys suggests what to do (copy: status prints X=1)  [exit=1, 24s, tree clean: true, key printed: false]
      Missing API_URL or ANON_KEY. Run 'pnpm exec supabase stop' and try again.
PASS  a command with no exit status counts as a failure (copy: status comes back as null)  [exit=1, 2s, tree clean: true, key printed: false]
      Command failed with exit code 1
      Control plane start failed
PASS  --skip-api --check  [exit=0, 49s, tree clean: true, key printed: false]
      Files=8, Tests=90,  1 wallclock secs ( 0.02 usr  0.01 sys +  0.03 cusr  0.04 csys =  0.10 CPU)
      To stop the store stack: pnpm exec supabase stop
PASS  --check --skip-api  [exit=0, 48s, tree clean: true, key printed: false]
      Files=8, Tests=90,  0 wallclock secs ( 0.02 usr  0.02 sys +  0.03 cusr  0.04 csys =  0.11 CPU)
      To stop the store stack: pnpm exec supabase stop
PASS  --skip-api alone writes the same snapshots  [exit=0, 49s, tree clean: true, key printed: false]
      Control plane: writing snapshot...
      Store: writing snapshot...
      Files=8, Tests=90,  1 wallclock secs ( 0.02 usr  0.01 sys +  0.05 cusr  0.02 csys =  0.10 CPU)
      To stop the store stack: pnpm exec supabase stop
PASS  --check, the whole run with the API step (the CI command)  [exit=0, 91s, tree clean: true, key printed: false]
      Files=8, Tests=90,  0 wallclock secs ( 0.04 usr  0.00 sys +  0.04 cusr  0.02 csys =  0.10 CPU)
      ✓ Seed complete: 3 products (1 variants, 1 opening movements created), 2 categories, 2 coupons upserted
      Tests  1203 passed | 5 skipped (1208)
      Tests  25 passed (25)
      The local database now holds test rows. Run 'pnpm db:rebuild --skip-api' to get a clean one.
      To stop the store stack: pnpm exec supabase stop
PASS  unit tests: unchanged checker: all pass  [29 passed, 0 failed]
PASS  unit tests: new check off: every "reports" test for it fails  [10 passed, 19 failed]
PASS  unit tests: DDL pattern off  [13 passed, 16 failed]
PASS  unit tests: catalog pattern off  [26 passed, 3 failed]
PASS  unit tests: -- comments not removed  [27 passed, 2 failed]
PASS  unit tests: -- inside a string treated as a comment  [28 passed, 1 failed]
PASS  unit tests: block comments not replaced  [28 passed, 1 failed]
tree clean at the end: true
```

## Proofs, SQL forms

The last group must give 0 hits:

```
PASS  want 1, got 1  alter type add value
PASS  want 1, got 1  materialized view
PASS  want 1, got 1  foreign table
PASS  want 1, got 1  server
PASS  want 1, got 1  statistics
PASS  want 1, got 1  local temporary table
PASS  want 1, got 1  drop after -- inside a string
PASS  want 1, got 1  drop after a doubled quote and --
PASS  want 1, got 1  catalog: count(*)
PASS  want 1, got 1  catalog: max(a.b)
PASS  want 1, got 1  catalog: quoted
PASS  want 1, got 1  catalog: select from
PASS  want 1, got 1  information_schema
PASS  want 1, got 1  drop trigger
PASS  want 1, got 1  drop function
PASS  want 1, got 1  drop index concurrently
PASS  want 1, got 1  alter table if exists
PASS  want 1, got 1  alter materialized view if exists
PASS  want 1, got 1  add column
PASS  want 1, got 1  add, without the word column
PASS  want 1, got 1  drop constraint
PASS  want 1, got 1  drop identity
PASS  want 1, got 1  comment between words
PASS  want 1, got 1  line break
PASS  want 2, got 2  two in one file
PASS  want 1, got 1  control plane
PASS  want 0, got 0  plain create and drop
PASS  want 0, got 0  public table after begin
PASS  want 0, got 0  plpgsql in a function after create function
PASS  want 0, got 0  join to a catalog, first table public (documented limit)
PASS  want 0, got 0  drop trigger variable then if exists
PASS  want 0, got 0  -- comment
PASS  want 0, got 0  -- comment after a string with a quote
PASS  want 0, got 0  before the baseline
PASS  want 0, got 0  archived
PASS  want 0, got 0  pgTAP file
36/36 as expected
```

## Local tiers, on `8c4bb89`

```
typecheck exit=0
unit exit=0
 Test Files  80 passed (80)
      Tests  834 passed (834)
invariants exit=0    (audit:invariants:strict)
All invariant checks passed.
```

## Blocked / Assumptions / Not verified

- **Blocked:** nothing in this round. The hosted project was not contacted.
- **Assumed:** CI's Linux image gives the same catalog, and two test workers are enough there.
- **Not verified when written:** `schema-replay` had never run. A real process killed by a signal was not
  tried; only a missing exit status was simulated. The last-admin error in `sec005-007-p2` was not
  captured. E2E tests do not run on a rebuilt database.

# Round 6 — the second audit's findings (2026-12-01)

Prompts: `prompts/reproducible-database-s3a-6.md` and `…-6-fix-1.md`. Findings and fixes:
`reproducible-database-s3a-audit-2.md`. AGY wrote the code, now with `gemini-4-hydrogen-high`, and no
notes. The orchestrator ran everything below. On `9f4e749`, before this round, `schema-replay` passed on
its first CI run (46542610608, 158 s): 90 pgTAP tests, 1203 API tests passed and 5 skipped, and 25
serial tests passed. Test and the invariant workflow passed too, and the hosted seed printed
`0 variants, 0 opening movements created`.

**AGY's model changed.** The first launch failed with `--effort is not supported for model
"gemini-3.8-flash-high"`. The program had not changed since 2026-11-30 15:15, but its model list no
longer has that model. The Gemini models are now `gemini-4-hydrogen-*`, with the effort in the name, so
the launcher's effort is `none`. The MCP block was tested on this program with an earlier model, not
with this one. `scripts/agent/run-agent.cmd` still uses the old model by default (a follow-up outside
this PR).

## Changes beyond the findings

- `scripts/db/redact.mjs` is new. Its permanent test is
  `artifacts/store/src/__tests__/db-redact.test.ts`.
- The new check reads the raw SQL file, because `readableSql` replaces one-line comments and would
  break nested ones. The builder chose this and listed it; the review accepted it. With that line
  switched off, the nested-comment test fails.
- Both comments restored in round 5 are still there. No other comment was removed.

## Tests touched

No test was deleted, renamed, skipped or weakened. Changed: the `'image/*'` test (stronger input) and
`default_rows.test.sql` (one new assertion; its plan goes from 5 to 6). New:
`invariant-silent-skips-forms.test.ts` and `db-redact.test.ts`. pgTAP went from 90 tests to 91.

## Mistakes in the orchestrator's own work

- The round 6 prompt caused the table problem above.
- A command that only prepared proof scripts was blocked by a safety check, because its quoting could
  not be read. It deleted nothing, and it never ran. The check allows such a command again in plain
  syntax, and it was sent that way. A run that had already started with the old scripts was stopped. The
  tree was unchanged, port 5000 was free, and no proof process was left. Its output is not used here.

## Proofs, API step

Local stack only. The first foreign server starts after the build, before the second port check. The
second takes the port after that check, before our server starts. The F2 cases load the repository's
real dotenv from a test file with an invalid address, and connect to nothing:

```
PASS  control: fixed good results pass  [6s, port 5000 listeners after: 0, leaked: none]
      RESULT ok
      ✓ Seed complete: 3 products (1 variants, 1 opening movements created), 2 categories, 2 coupons upserted
      Tests  1203 passed | 5 skipped (1208)
      Tests  25 passed (25)
PASS  guard: a listed env file exists  [0s, port 5000 listeners after: 0, leaked: none]
      RESULT error: Found scripts/package.json. Remove it or run with --skip-api.
PASS  guard: not a loopback URL  [0s, port 5000 listeners after: 0, leaked: none]
      RESULT error: API_URL hostname example.invalid is neither 127.0.0.1 nor localhost
PASS  guard: port 5000 in use on 127.0.0.1
      RESULT error: Port 5000 on 127.0.0.1 is in use. Run with --skip-api.
PASS  guard: port 5000 in use on ::1
      RESULT error: Port 5000 on ::1 is in use. Run with --skip-api.
PASS  F1: a foreign server starts during the build  [2s, port 5000 listeners after: 0, leaked: none]
      RESULT error: Port 5000 on 127.0.0.1 is in use. Run with --skip-api.
PASS        the foreign server received: nothing
PASS  F1: a foreign server takes the port after the second check, before our server has it  [5s, port 5000 listeners after: 0, leaked: none]
      RESULT error: Server process exited prematurely with code 1
PASS        the foreign server received: nothing
PASS  F2: DOTENV_* set in the shell: the seed keeps the local URL  [0s, port 5000 listeners after: 0, leaked: none]
      RESULT error: seed:test failed with exit code 3
      Seed complete: would use http://127.0.0.1:44321, DOTENV_ names left: 0
PASS  F2 control: without the filter, the same setting changes the URL (the probe does not connect)  [0s, port 5000 listeners after: 0, leaked: none]
      RESULT error: seed:test failed with exit code 3
      Seed complete: would use https://hosted.example.invalid, DOTENV_ names left: 3
PASS  seed fails  [0s, port 5000 listeners after: 0, leaked: none]
      RESULT error: seed:test failed with exit code 3
PASS  server exits at start: the log is shown  [3s, port 5000 listeners after: 0, leaked: none]
      RESULT error: Server process exited prematurely with code 1
      --- Server log (last 40 lines) ---
      Error: Cannot find module '<repo>/artifacts\api-server\dist\zz-missing.mjs'
PASS  server never becomes healthy (the copy waits 3s)  [5s, port 5000 listeners after: 0, leaked: none]
      RESULT error: Server failed to become healthy within 30s
PASS  promotion matches no row  [5s, port 5000 listeners after: 0, leaked: none]
      RESULT error: Standing admin expected 'admin', got ''
PASS  promotion returns two rows  [5s, port 5000 listeners after: 0, leaked: none]
      RESULT error: Standing admin expected 'admin', got 'admin
PASS  sign-in fails: the server log is shown  [5s, port 5000 listeners after: 0, leaked: none]
      RESULT error: mock-otp failed with HTTP 404
      --- Server log (last 40 lines) ---
PASS  server dies before run 5, although both runs print good results  [6s, port 5000 listeners after: 0, leaked: none]
      RESULT error: API test run 5 failed: Server exited with signal SIGTERM; run 6 failed: Server exited with signal SIGTERM
PASS  run 5: a failed test, exit code 0  [5s, port 5000 listeners after: 0, leaked: none]
      RESULT error: API test run 5 failed: 1 test(s) failed
PASS  run 5: good line, exit code 1  [5s, port 5000 listeners after: 0, leaked: none]
      RESULT error: API test run 5 failed: exit code 1
PASS  run 5: one more skipped test  [5s, port 5000 listeners after: 0, leaked: none]
      RESULT error: API test run 5 failed: Skipped 6 tests (max allowed: 5)
PASS  run 5: no summary line  [5s, port 5000 listeners after: 0, leaked: none]
      RESULT error: API test run 5 failed: Missing Tests summary line
PASS  run 5: nothing passed  [5s, port 5000 listeners after: 0, leaked: none]
      RESULT error: API test run 5 failed: No tests passed
PASS  run 6: one skipped test  [5s, port 5000 listeners after: 0, leaked: none]
      RESULT error: API test run 6 failed: Skipped 1 tests (max allowed: 0)
PASS  run 6: a failed test  [5s, port 5000 listeners after: 0, leaked: none]
      RESULT error: API test run 6 failed: 1 test(s) failed
PASS  both runs fail: both outputs are shown  [5s, port 5000 listeners after: 0, leaked: none]
      RESULT error: API test run 5 failed: Missing Tests summary line; run 6 failed: Missing Tests summary line
      ZZ-RUN-5 output
      ZZ-RUN-6 output
      --- Server log (last 40 lines) ---
PASS  keys and tokens in a failing test output are hidden  [5s, port 5000 listeners after: 0, leaked: none]
      RESULT error: API test run 5 failed: Missing Tests summary line
      anon=[REDACTED_ANON_KEY]
      service=[REDACTED_SERVICE_KEY]
      jwt=[REDACTED_JWT]
      [REDACTED_KEY] [REDACTED_KEY]
PASS  real run 5 with the server dead (real tests, not a fixed result)  [50s, port 5000 listeners after: 0, leaked: none]
      RESULT error: API test run 5 failed: Skipped 56 tests (max allowed: 5); run 6 failed: Server exited with signal SIGTERM
      Tests  1152 passed | 56 skipped (1208)
      Tests  25 passed (25)
      Tests  25 passed (25)
done
```

## Proofs, `rebuild.mjs` and the checker's unit tests

On `5256865`, before the fix, the F8 case failed on the two table rows, and the other 24 passed. All
results here, and in every section of this round, are from `a978d2a`:

```
PASS  usage error: --chekc  [exit=2, 0s, tree clean: true, key printed: false]
      Usage: node scripts/db/rebuild.mjs [--check] [--skip-api]
PASS  usage error: --check --check  [exit=2, 0s, tree clean: true, key printed: false]
      Usage: node scripts/db/rebuild.mjs [--check] [--skip-api]
PASS  usage error: --skip-api --check x  [exit=2, 0s, tree clean: true, key printed: false]
      Usage: node scripts/db/rebuild.mjs [--check] [--skip-api]
PASS  a failed control-plane stop fails the run (copy: the stop command exits 4)  [exit=1, 39s, tree clean: true, key printed: false]
      To stop the store stack: pnpm exec supabase stop
      Command failed with exit code 4
PASS  status without a URL or keys suggests what to do (copy: status prints X=1)  [exit=1, 39s, tree clean: true, key printed: false]
      Missing API_URL or ANON_KEY. Run 'pnpm exec supabase stop' and try again.
PASS  a command with no exit status counts as a failure (copy: status comes back as null)  [exit=1, 2s, tree clean: true, key printed: false]
      Command failed with exit code 1
      Control plane start failed
PASS  F8: a failed start shows the SQL error and hides the values (copy: start prints fixed text)  [exit=1, 2s, tree clean: true, key printed: false]
      ERROR: duplicate key value violates unique constraint "payment_methods_pkey" (SQLSTATE 23505)
      Key (code)=(cash) already exists.
      JWT_SECRET=[REDACTED]
      │ Access Key │ [REDACTED] │
      │ Secret Key │ [REDACTED]  │
      postgresql://postgres:[REDACTED]@127.0.0.1:5432/postgres
PASS  F9: with SUPABASE_WORKDIR set, status alone follows it (store found: false); with --workdir . it does not (store found: true)
PASS  F9: the whole script with SUPABASE_WORKDIR pointing elsewhere  [exit=0, 77s, tree clean: true, key printed: false]
      Files=8, Tests=91,  1 wallclock secs ( 0.05 usr  0.02 sys +  0.07 cusr  0.03 csys =  0.17 CPU)
PASS  --skip-api --check  [exit=0, 70s, tree clean: true, key printed: false]
      Files=8, Tests=91,  0 wallclock secs ( 0.03 usr  0.04 sys +  0.10 cusr  0.02 csys =  0.19 CPU)
      To stop the store stack: pnpm exec supabase stop
PASS  --check --skip-api  [exit=0, 70s, tree clean: true, key printed: false]
      Files=8, Tests=91,  1 wallclock secs ( 0.04 usr  0.02 sys +  0.08 cusr  0.04 csys =  0.18 CPU)
      To stop the store stack: pnpm exec supabase stop
PASS  --skip-api alone writes the same snapshots  [exit=0, 72s, tree clean: true, key printed: false]
      Control plane: writing snapshot...
      Store: writing snapshot...
      Files=8, Tests=91,  1 wallclock secs ( 0.05 usr  0.02 sys +  0.09 cusr  0.02 csys =  0.18 CPU)
      To stop the store stack: pnpm exec supabase stop
PASS  --check, the whole run with the API step (the CI command)  [exit=0, 132s, tree clean: true, key printed: false]
      Files=8, Tests=91,  1 wallclock secs ( 0.04 usr  0.04 sys +  0.07 cusr  0.04 csys =  0.19 CPU)
      ✓ Seed complete: 3 products (1 variants, 1 opening movements created), 2 categories, 2 coupons upserted
      Tests  1203 passed | 5 skipped (1208)
      Tests  25 passed (25)
      The local database now holds test rows. Run 'pnpm db:rebuild --skip-api' to get a clean one.
      To stop the store stack: pnpm exec supabase stop
PASS  unit tests: unchanged checker: all pass  [45 passed, 0 failed]
PASS  unit tests: new check off: every "reports" test for it fails  [17 passed, 28 failed]
PASS  unit tests: DDL pattern off  [26 passed, 19 failed]
PASS  unit tests: catalog pattern off  [41 passed, 4 failed]
PASS  unit tests: comments not removed  [38 passed, 7 failed]
PASS  unit tests: -- inside a string treated as a comment  [44 passed, 1 failed]
PASS  unit tests: block comments not replaced  [44 passed, 1 failed]
PASS  unit tests: raw file not read: nested comments break  [44 passed, 1 failed]
PASS  unit tests: duplicate_ handlers not checked  [42 passed, 3 failed]
PASS  unit tests: to_reg functions not checked  [43 passed, 2 failed]
PASS  unit tests: F7: a careless multi-line regex in readableSql  [43 passed, 2 failed]
PASS  unit tests: F7: no limit on quotes and semicolons  [44 passed, 1 failed]
tree clean at the end: true
```

## Proofs, redaction of the real CLI output

Each real local secret is looked for in the output after redaction, with agent detection on and off. No
secret is printed:

```
secrets checked: ANON_KEY, JWT_SECRET, PUBLISHABLE_KEY, S3_PROTOCOL_ACCESS_KEY_ID, S3_PROTOCOL_ACCESS_KEY_SECRET, SECRET_KEY, SERVICE_ROLE_KEY
PASS  supabase status --workdir . -o env  [raw shows 7 secrets; still visible: none]
PASS  supabase status --workdir .  [raw shows 7 secrets; still visible: none]
PASS  supabase status --workdir . -o json  [raw shows 7 secrets; still visible: none]
PASS  supabase status --workdir . -o yaml  [raw shows 7 secrets; still visible: none]
PASS  supabase status --workdir . -o pretty  [raw shows 4 secrets; still visible: none]
PASS  supabase status --workdir . --output-format json  [raw shows 7 secrets; still visible: none]
PASS  supabase status --workdir . --agent no  [raw shows 4 secrets; still visible: none]
PASS  supabase start --workdir . --agent no -x realtime -x   [raw shows 4 secrets; still visible: none]
PASS  supabase start --workdir . -x realtime -x imgproxy -x  [raw shows 7 secrets; still visible: none]
PASS  kept as is: ERROR: duplicate key value violates unique constraint "payment_methods_pkey" (SQLSTATE 23505)
PASS  kept as is: Key (slug)=(terms) already exists.
PASS  kept as is: insert or update on table "a" violates foreign key constraint "b_fkey"
PASS  kept as is: DETAIL:  Key (method)=(cash) is not present in table "payment_methods".
PASS  kept as is: At statement: 2
no problem found
```

## Proofs, D5 (F5) and the SQL forms

The database was rebuilt before the D5 mutations. Each mutation is rolled back by the file:

```
unmutated: plan=6
   ok 5 - D5: a counter sale paid in cash returns status posted
   ok 6 - D5: the sale passes the checks that run at commit
the payment row is never inserted: plan=6
   ok 5 - D5: a counter sale paid in cash returns status posted
   not ok 6 - D5: the sale passes the checks that run at commit
   #     died: ST027: Counter sale 00000000-0000-4000-8000-0000000000d3 requires payment rows summing to total 10.00 (found 0 rows summing to 0.00)
the payment has the wrong amount: plan=6
   ok 5 - D5: a counter sale paid in cash returns status posted
   not ok 6 - D5: the sale passes the checks that run at commit
   #     died: ST027: Counter sale 00000000-0000-4000-8000-0000000000d3 requires payment rows summing to total 10.00 (found 1 rows summing to 11.00)
```

```
PASS  want 1, got 1  alter type add value
PASS  want 1, got 1  materialized view
PASS  want 1, got 1  foreign table
PASS  want 1, got 1  server
PASS  want 1, got 1  statistics
PASS  want 1, got 1  local temporary table
PASS  want 1, got 1  drop after -- inside a string
PASS  want 1, got 1  drop after a doubled quote and --
PASS  want 1, got 1  catalog: count(*)
PASS  want 1, got 1  catalog: max(a.b)
PASS  want 1, got 1  catalog: quoted
PASS  want 1, got 1  catalog: select from
PASS  want 1, got 1  information_schema
PASS  want 1, got 1  drop trigger
PASS  want 1, got 1  drop function
PASS  want 1, got 1  drop index concurrently
PASS  want 1, got 1  alter table if exists
PASS  want 1, got 1  alter materialized view if exists
PASS  want 1, got 1  add column
PASS  want 1, got 1  add, without the word column
PASS  want 1, got 1  drop constraint
PASS  want 1, got 1  drop identity
PASS  want 1, got 1  comment between words
PASS  want 1, got 1  line break
PASS  want 2, got 2  two in one file
PASS  want 1, got 1  control plane
PASS  want 0, got 0  plain create and drop
PASS  want 0, got 0  public table after begin
PASS  want 0, got 0  plpgsql in a function after create function
PASS  want 0, got 0  join to a catalog, first table public (documented limit)
PASS  want 0, got 0  drop trigger variable then if exists
PASS  want 0, got 0  -- comment
PASS  want 0, got 0  -- comment after a string with a quote
PASS  want 0, got 0  before the baseline
PASS  want 0, got 0  archived
PASS  want 0, got 0  pgTAP file
36/36 as expected
```

## Redaction test without its fix, and the local tiers

Three of the four tests fail without the table separator. The fourth checks text that must stay
unchanged. Unit tests went from 834 in 80 files (round 5) to 854 in 82:

```
commit: a978d2a
db-redact test without the table separator:
   ×  hides secret values across table rows, env/json/colon pairs, tokens, and postgres URLs
   ×  preserves table layout with row names and closing box-drawing separator
   ✓  leaves non-secret database errors and ASCII-pipe catalog lines unchanged
   ×  sanitizes unnamed known secrets alongside table rows
        Tests  3 failed | 1 passed (4)
db-redact test as committed:
   ✓  hides secret values across table rows, env/json/colon pairs, tokens, and postgres URLs
   ✓  preserves table layout with row names and closing box-drawing separator
   ✓  leaves non-secret database errors and ASCII-pipe catalog lines unchanged
   ✓  sanitizes unnamed known secrets alongside table rows
        Tests  4 passed (4)
typecheck exit=0
unit exit=0
  Test Files  82 passed (82)
  Tests  854 passed (854)
audit:invariants:strict exit=0
  All invariant checks passed.
docs:index:check exit=0
  All indexes current.
tree clean at the end: true
```

## Blocked / Assumptions / Not verified

- **Blocked:** nothing in this round. The hosted project was not contacted.
- **Assumed:** nothing further.
- **Not verified:** the new `concurrency` rule and paths in `schema-replay.yml` by anything but reading:
  GitHub has not run them on `main`. See also "Left as known limits" in the audit file.
