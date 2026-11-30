# Design note — reproducible database, slice S3a (baseline and rebuild)

Spec: `docs/tasks/reproducible-database.md` (§4 squash approved by the owner, 2026-11-29).
Branch: `phase/reproducible-database`. Written by the orchestrator, 2026-11-29. **Approved by the
owner, 2026-11-30.** Round 1 corrected several points below, including the CLI commands, the
config file name, the test count and what the directory-scan tests can catch. Where they differ,
`docs/audits/reproducible-database-notes.md` is right.

## 1. Facts this note rests on (read on 2026-11-29)

- Test project `jcvsnoiacrknzejouxah`: PostgreSQL 17.11. Extensions: `pg_trgm` and `unaccent` in
  `public`; `pgcrypto`, `uuid-ossp`, `pg_stat_statements` in `extensions`; `supabase_vault`.
- `auth.users` carries one of our triggers: `trg_new_user → public.handle_new_user`.
- Storage: buckets `product-images` and `site-assets` (both public); four `SiteAssets:` policies on
  `storage.objects`; none for `product-images`.
- `rls_auto_enable` is the function of the event trigger `ensure_rls`, next to the platform's own
  event triggers (`pgrst_ddl_watch`, `issue_pg_net_access`, …). Platform-created: it stays out of
  the baseline.
- `SECURITY DEFINER` functions `anon` may execute: `handle_new_user`, `is_admin`, `rls_auto_enable`,
  `trg_capture_stocktake_line_snapshot`. Three are trigger functions (PostgREST cannot call them);
  `is_admin` is the RLS helper by design.
- Supabase CLI docs (searched 2026-11-29): `supabase db pull` writes the remote schema as
  `supabase/migrations/<timestamp>_remote_schema.sql` and records it as applied in the remote
  history; `db dump`/`db pull` leave out `auth`, `storage` and extension schemas; `db pull` needs
  Docker and a linked project; `migration repair --status reverted|applied` edits only the history
  table; CI installs the CLI with `supabase/setup-cli@v1`. Flags beyond these are checked against
  `supabase <command> --help` of the pinned version in round 1, and listed in the notes.
- **Fifteen test files and the invariant checker read migration files by path** — found while
  writing this note; the spec missed it. §5 handles it.

## 2. Files after S3a

| Path | What |
|---|---|
| `supabase/config.toml` | from `supabase init`; `[db] major_version = 17`; `[db.seed] enabled = false` |
| `supabase/migrations/<T>_remote_schema.sql` | the baseline, from `db pull`, reviewed (§4) |
| `supabase/migrations/<T+1>_auth_storage.sql` | `trg_new_user`, both buckets, the four `SiteAssets` policies — copied from their latest tracked definitions |
| `supabase/archive/pre-baseline/` | `schema.sql` and the 79 migrations, moved with `git mv`, names unchanged |
| `supabase/schema.snapshot.sql` | generated: the current schema as Postgres prints it (§3) |
| `scripts/db/catalog.sql` | the listing that produces the snapshot |
| `scripts/db/rebuild.mjs` | `pnpm db:rebuild` |
| `.github/workflows/schema-replay.yml` | the CI job |

The control-plane chain gets the same layout under `supabase/control-plane/` with its own
`config.toml` (different ports, `--workdir`). It has no hosted copy to compare with, so its
snapshot comes from its own first replay.

## 3. The snapshot replaces `schema.sql` as the one readable current schema

`schema.sql` was hand-kept and incomplete; nobody could say what the database contained. Its
successor is generated, so it cannot drift: `scripts/db/catalog.sql` prints, sorted, one block per
object — `pg_get_functiondef` for every function in `public`, view definitions, tables with columns
(type, nullability, default) and constraints, indexes, policies (command, roles, `USING`, `WITH
CHECK`), triggers, the ACL of every table and function (`relacl`, `proacl`), storage buckets and
policies, and the `auth.users` trigger. `db:rebuild` writes it to `supabase/schema.snapshot.sql`;
`schema-replay` fails if the committed file differs. A migration PR commits the regenerated
snapshot with it, so the reviewer sees the effect of the migration, not only its text.

The same listing run against the test project (through the owner's link, §6 step 5) proves the
baseline equals what 1 200 integration and 51 E2E tests pass against.

## 4. Reviewing the baseline

`db pull` output is not trusted as is. Round 1 writes a throwaway script (not committed) that, for
every function, view and policy in the baseline, finds its latest definition in the archived chain
and compares them with whitespace and quoting normalised. The notes list every difference with a
verdict: *keep the live version* (it is what the tests exercise; name the reason) or *replace with
the tracked one*. Known entries before starting: `orders.admin_notes` (tracked, never applied, read
by no code — leave it out and say so), and `rls_auto_enable` (platform — leave it out). Also check
that the dump keeps `REVOKE … FROM anon` lines: Supabase's default privileges grant new functions
to `anon` and `authenticated`, so a function whose revoke is missing would come back callable. The
ACL lines in the snapshot catch this.

## 5. Tests and invariants that read migration files

Moving the 79 files changes paths, not text. The rule (`AGENTS.md`, Deny) forbids deleting or
weakening a test; repointing a path weakens nothing here, because each of these tests reads one
fixed, already-committed migration, and committed migrations never change (`supabase/AGENTS.md`).

- **Repoint to `supabase/archive/pre-baseline/`** through one path constant per package (a new
  `sql-paths.ts` beside each package's tests): `variants-ledger-rls`,
  `allow-negative-stock`, `invariant-stock-signals-schema`, `m1-schema-additions-migration`, the
  seven `m2c-reservations-*` files, and `orders.test.ts` (reads `schema.sql`).
- **Directory scans** (`sec001-migration-structure`, `sec002-sec004-migration-structure`,
  `sec005-007-p2.integration`): scan both the archive and `supabase/migrations/`, so a later
  migration that undoes a fix is still caught.
- **Unchanged:** `invariant-counter-sale-payments`, `invariant-definer-grants`,
  `invariant-stock-signals` — they build fixture directories of their own.
- **`scripts/audit/check-invariants.mjs`:** checks that name a file (`on-hand-repair-setting-isolation`
  allows `…20261104110000_m2a_functions_triggers.sql`) get the archive path plus the baseline;
  checks that scan `supabase/migrations/` or `schema.sql` scan the baseline, later migrations and
  the archive. Every check is run against the baseline before merge; each new hit is either a real
  finding (reported, not silenced) or a formatting difference fixed in the check, listed by name.

Every test touched is named in the notes with the before/after path.

## 6. Order of work (round 1)

1. `supabase init`; `config.toml` as in §2. Pin the CLI as a devDependency (`supabase`, exact
   version, older than `minimumReleaseAge`); add it to `onlyBuiltDependencies` — its postinstall
   downloads the binary. If the release age blocks the current version, use the newest allowed one.
2. `git mv` `schema.sql` and the 79 migrations to the archive; §5 repoints; unit tier green.
3. **Owner, once, in his own terminal** (Docker Desktop running; the commands go in the notes):
   `supabase login`; `supabase link --project-ref jcvsnoiacrknzejouxah` (database password typed
   by him); `supabase migration repair --status reverted <the 9 versions in the remote history>`;
   `supabase db pull`. Agents never see the password (`AGENTS.md`, Deny).
4. Review (§4); write `<T+1>_auth_storage.sql`; `catalog.sql`; `rebuild.mjs`.
5. Owner runs `catalog.sql` against the test project (the same link); the diff against the local
   snapshot is empty or every line is explained in the notes.
6. `schema-replay.yml`: `setup-cli`, `supabase start -x` with only db, rest, auth, storage and kong
   (names from `--help`), `db reset --local`, snapshot diff, anon probe, `seed:test`, API server,
   `api-integration`. Runs on PRs touching `supabase/`, `scripts/db/` or itself, and on `main`.
7. Typecheck, `test:unit`, `audit:invariants`, notes with real output.

The **anon probe** (spec §5.4): allow-list = the four functions in §1, each with its reason. A
PostgREST `POST /rest/v1/rpc/post_counter_sale` with the anon key must answer `42501`/401.

## 7. Better than the spec, and why

- **`db pull` instead of a raw dump.** It writes the migration *and* marks it applied on the test
  project in one step; the spec's separate "repair the history" step becomes part of it.
- **The generated snapshot (§3).** The spec only compared a listing; committing it gives the
  project back a readable current schema, which `schema.sql` once pretended to be.
- **Spec §9 asked for a connection string;** the CLI needs a login token and the database
  password instead. Same owner, same rule: never in the repository, never seen by an agent.

## 8. Blocked / Assumptions / Not verified

- Blocked on the owner for §6 steps 3 and 5 (password; Docker Desktop running).
- Assumed: `db pull` refuses while the remote history lists versions the local folder lacks, hence
  the `repair --status reverted` first. Checked in round 1 with `migration list`.
- Not verified: whether `db pull` emits `CREATE EXTENSION` for `pg_trgm` and `unaccent` in
  `public`; the CLI's exact `-x` service names; whether the local stack's image is Postgres 17.x;
  the job's time with image pulls. Each is a line in the notes.
- File length: `20261130070200_restore_variant_cost_basis_guards.sql` (223 lines, added in round 1)
  holds one function, which Postgres replaces only as a whole;
  `rebuild.mjs` and the workflow stay under 200 lines; the baseline and the snapshot
  are generated and exempt by nature — said here as the rule asks.
- Tests deleted, renamed or weakened: none planned; fifteen repointed (§5).

## 9. Addendum, 2026-12-01 — the rest of S3a

Written by the orchestrator under the owner's standing instruction (2026-11-30) to make technical
choices and report them. Where it differs from §§2-6, this section is right. It covers no change to
the hosted project: applying a migration there still needs the owner's login and approval.

### 9.1 The squash lost rows, not only text

`db pull` copies the schema and no data, so the rows the archived chain inserted are missing from a
rebuilt database. §4 compared definitions, and `catalog.sql` does not list rows, so neither could
see it. The first two were reproduced on a fresh build and rolled back:

| Missing | What happens without it |
|---|---|
| the one `site_settings` row | `SELECT … INTO` finds no row, so `v_allow_negative` is `NULL` and the reserved-stock check is skipped: with 5 on hand and 4 reserved, an online order for 3 is **accepted**. With the row, it is refused (`ST014`). By reading, the settings page also has no row to update |
| four `payment_methods` | a cash `post_counter_sale` fails: `23503 … (method)=(cash) is not present`. With the `cash` row it posts. By reading, the other methods fail too |
| three system `pages` | by reading: there are no delivery, returns or terms pages |
| `store_settings` keys | by reading: the code that uses them falls back to the same numbers, so only the stored keys are missing |

**Fix:** a new migration after the baseline, `20261201100000_restore_default_rows.sql`, with the
archived values and `ON CONFLICT DO NOTHING`.
- *Empty database:* it gets the archived rows, except those left out below. *Existing rows:*
  unchanged, including a payment method the shop switched off. It only adds rows that are missing, so
  a row removed by hand comes back. By reading, the API refuses to delete a system page.
- *Which earlier decisions it meets:* the `single_row` check fixes the `site_settings` id, and the
  PATCH route updates that id. `20261118170300` deleted `free_delivery_threshold`, so it stays out.
- **Left out on purpose:** the first shop's phone and e-mail (`store-provisioning.md` §1), and the
  city, social links, announcement texts and `installment_months`. A name search of `artifacts/**/src`,
  `lib` and `scripts` finds none of these keys. `GET /admin/settings` lists whatever keys exist.
- **Not changed here:** the functions still skip the check if the settings row is ever missing. That
  is older than this branch and is a separate follow-up.

### 9.2 Finding 8

Six `m2c-reservations-*` files and `allow-negative-stock` check objects in the frozen `schema.sql`.
Those checks move to pgTAP, which runs the functions and reads the views and grants on the built
database. The seven tests stay, and keep every check of a committed migration. Each moved assertion
is listed in the notes with its replacement.

### 9.3 The snapshot is `supabase/schema.snapshot.txt`

It is a listing, not SQL that can run, and the invariant checker reads every `.sql` file. `.txt` is
also the extension in the spec (§5.3). The control plane gets its own.

### 9.4 The control-plane chain

`--workdir` must be the folder that **contains** `supabase/`. So `supabase/control-plane/` becomes the
workdir, and the nine files move unchanged, with `git mv`, to `supabase/control-plane/supabase/migrations/`.
Two tests read the old path: `sec007-control-plane-migration-structure` and `sec005-007-p2`. The
second **skips** when the file is missing, so each test's status is compared before and after.

Tried in a throwaway project: all nine files apply from empty, with their `001_` names, using Postgres
alone (84 MB, no other container). A second `migration up` applies nothing, and `catalog.sql` runs.

### 9.5 `pnpm db:rebuild` is the whole of spec §5, and CI runs the same command

One script for both, so CI and a developer cannot test different things. It runs in this order:

1. **Control plane:** start Postgres, `db reset --no-seed`, snapshot, `migration up`, snapshot again
   (must be equal), stop.
2. **Store:** the same steps on a stack with only the services the tests need, then pgTAP and the anon
   probe. `start` can restore an old volume, so `reset` always runs. A skipped object is caught by the
   invariant checker, not here (9.7).
3. **API** (`--skip-api` leaves this out): `seed:test`, the API server, `api-integration` and the
   serial tests, with the `test.yml` toggles.

Plain `db:rebuild` writes the snapshots. `--check` fails if a committed one differs, and CI uses it.
**It must never reach a hosted database.** It passes no `--remote`, takes the URL and keys from the
local `supabase status`, stops unless the URL is a loopback address, and sets every database name the
seed, the server and the tests read. The API step also stops if a `.env` file exists, because the tests
would read it. It prints no key.

**Anon probe:** `schema_security.test.sql` already holds the allow-list (three functions;
`rls_auto_enable` is not in the baseline). The script adds the PostgREST half: `post_counter_sale` as
`anon` must return `42501`. `is_admin` as `anon` must return `false`, so an API that is down or
refuses everything cannot pass as a refusal.

**CI:** the CLI comes from the pinned devDependency, not `supabase/setup-cli`, so CI and local runs
use the same version. The job needs no secrets. It also runs when the seed, `package.json` or the
lockfile changes.

### 9.6 Not verified when this was written

Whether `api-integration` passes on a rebuilt database, and how long the CI job takes. If tests depend
on other rows in the hosted project, they will fail here. Each failure is a finding: a missing
default is restored by a migration, and test data goes in the seed. The test is not weakened.

### 9.7 What rounds 3 and 4 showed (2026-12-01)

- **The API tests pass on a rebuilt database, with one addition.** The orchestrator ran them on a fresh
  local build before round 5. The first run had 1 failure in `api-integration` and 8 in the serial
  tests, and it skipped the whole `staff-provisioning` file. The hosted project has a standing admin
  (`+994550000001`) that no tracked file creates. With that admin, after another fresh rebuild, nothing
  failed: `api-integration` and `env-validation` had 1203 passed and 5 skipped, and the serial tests
  had 25 passed. The notes will record the full output from the finished script.
- **`db:rebuild` creates that admin, and the seed does not.** The phone has a known test code, and CI
  runs the seed against the hosted project. Creating it in the seed would give a hosted database an
  admin that anyone who knows the code could use, wherever the test bypass is on. The step works only
  in the local container, after the loopback check. S3b will need the same step.
- **Skips are limited, not only failures.** Many API tests skip themselves when the server is
  unreachable, so exit code 0 alone proves little.
- **Silent skips are a checker rule.** CLI 3.4.0 does not print Postgres notices in any mode tried, so
  spec §5.1's "no notice of a skipped object" cannot be read from its output. No migration in either
  chain uses `IF [NOT] EXISTS` in DDL today, so the checker forbids it, along with catalog checks that
  do the same inside a `do` block. *Ordinary flow:* a migration creates or drops an object directly and
  fails loudly if it conflicts. *Intersects:* the rule that a migration must apply to an empty and a
  filled database. It still does, because each migration runs once per database. It does not catch
  `create or replace`, `on conflict do nothing` (default rows need it), or dynamic SQL.
- **Comments cannot hide text from the checker.** Round 3 used `insert/*seed*/into`. One-line block
  comments without quotes or semicolons are now read as a space. Longer or quoted ones are not covered.
