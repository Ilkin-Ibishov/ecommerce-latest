# One command builds the database from the repository

Status: active — next phase. Owner approved §4 (squash to a baseline) on 2026-11-29; §9 actions 2–3 pending.

Spec, 2026-11-29. Written by the architect.

`docs/tasks/store-provisioning.md` calls this work "the auth-hardening slice S3" and refuses to run
without it; that auth-hardening spec is not in the repository. This spec stands on its own and
replaces that reference.

## 1. Why this exists

Nothing can go to production, and no store can be provisioned, while the only database that works
is one patched by hand (`docs/knowledgebase/supabase-projects.md`). It also keeps CI slow: every PR
queues for the one shared test project in `ap-south-1`.

Measured on 2026-11-29 against the test project `jcvsnoiacrknzejouxah` (read-only catalog queries)
and the repository (`supabase/schema.sql` plus 79 files in `supabase/migrations/`):

| Compared by name | Result |
|---|---|
| Tables (51) | every live table is created by tracked SQL, and every tracked table exists live |
| Columns | every live column is created by tracked SQL; one tracked column is not live: `orders.admin_notes` (`20260605114453`), read by no code |
| Functions (45) | all tracked; one live-only: `rls_auto_enable`, in no file — probably created by the platform, not verified |
| RLS policies | all tracked |
| Migration history on the live project | 9 rows in `supabase_migrations.schema_migrations`, against 79 files |

**What this does not show, and this phase must:** whether the files run, in order, on an empty
database (`schema.sql` creates `order_status` without `IF NOT EXISTS`, for one); and whether
function bodies, policy expressions, column types and defaults, constraints, indexes, grants,
triggers on `auth.users`, storage buckets and their policies match. Names are covered; behaviour
is unknown.

## 2. Scope

Three slices, each with its own PR and gate (§6):

- **S3a — Baseline and rebuild.** A Supabase CLI project in `supabase/` (`config.toml`), one
  baseline that builds the whole public schema, `pnpm db:rebuild` that builds a local database from
  empty and runs the probes (§5), and a CI job `schema-replay` that does the same on every PR that
  touches `supabase/` and on every push to `main`.
- **S3b — A database per CI run.** `integration-e2e` runs against a local Supabase stack started in
  the job, not against the shared test project. That removes the queue (`concurrency:
  supabase-test-project`) and the round trips to Mumbai.
- **S3c — Migrations reach hosted databases only through CI.** On push to `main`, CI applies new
  migrations to the test project with `supabase db push`. Nobody applies schema through
  `execute_sql` again.

The control-plane database (`supabase/control-plane/migrations/`, 9 files) gets the same treatment
in S3a as a second chain: provisioning needs a production control plane too.

## 3. The invariants that define this phase

> **A database built from the repository alone passes the same integration and E2E tests as the
> test project does today.**

> **No schema change reaches any database except as a committed migration.**

## 4. The decision to take first: squash or repair

| | A. Squash to a baseline (recommended) | B. Repair the replay |
|---|---|---|
| What | Dump the test project's schema once; commit it as one baseline migration; move `schema.sql` and the 79 files to `supabase/archive/pre-baseline/` | Keep the 79 files; fix each one until they run in order from empty |
| Source of truth | the database 1 200 integration tests and 51 E2E tests pass against | history, partly applied by hand and partly never applied |
| Effort | one dump, one line-by-line review | unknown; every fix is to a file `supabase/AGENTS.md` says never to edit |
| Risk | the dump carries hand-made mistakes into the baseline | a replay that runs but differs from what was tested |

**Recommendation: A.** The review of the dump is the safeguard: the design note lists every
difference between the dump and the latest tracked definition of the same object, and each one is
either kept (with the reason) or replaced by the tracked version. `rls_auto_enable` and
`orders.admin_notes` are the first two entries. Moving the old files is not editing them; git keeps
them, and the archive folder keeps them readable.

The dump must include, besides `public`: the trigger on `auth.users` (`handle_new_user`), storage
buckets and their policies (the `SiteAssets` policies), extensions, and grants to `anon`,
`authenticated` and `service_role`. A plain `pg_dump --schema=public` misses all of them.

## 5. The probes — what "works" means

`pnpm db:rebuild` and the `schema-replay` job both:

1. start a local Supabase stack and apply the baseline and every later migration from empty;
   exit 0, no error and no notice of a skipped object;
2. apply the chain a second time to the same database (`supabase migration up`): nothing changes;
3. run the catalog listing (below) and compare it with the committed snapshot
   `supabase/catalog.snapshot.txt`; any difference fails the job, and a migration PR updates the
   snapshot in the same commit;
4. **anon-grant probe:** `anon` and `authenticated` may `EXECUTE` no `SECURITY DEFINER` function
   outside an allow-list the design note writes down with a reason per function; a PostgREST call
   as `anon` to one function outside the list returns `42501`;
5. run `pnpm run seed:test` and the `api-integration` tier against the local stack.

**Catalog listing** (`scripts/db/catalog.sql`, plain SQL, sorted, one line per object): tables and
columns with type, nullability and default; constraints; indexes; functions with signature,
`SECURITY DEFINER`, `search_path` and `md5` of the definition; policies with command, roles and
expressions; triggers; grants on `public`; storage buckets and policies. The same listing run
against the test project is how S3a proves the baseline equals what is tested, and how S3c later
detects drift.

## 6. Slices, gates and definition of done

| Slice | Done when | Gate to start the next |
|---|---|---|
| S3a | Baseline reviewed (§4); `pnpm db:rebuild` passes §5 on a clean machine; `schema-replay` green; the listing of a fresh local build equals the test project's, differences explained in the notes; the test project's migration history repaired to mark the baseline applied | `schema-replay` green on five consecutive PRs |
| S3b | `integration-e2e` uses the local stack; the `concurrency` group removed; all tiers green | job time measured against today's 6 min 23 s (run 46183269191) |
| S3c | Push to `main` runs `supabase db push` to the test project; a listing diff after it is empty | — |

Every slice: `pnpm run typecheck`, `pnpm test:unit`, `pnpm run audit:invariants` pass; notes in
`docs/audits/reproducible-database-notes.md` with real command output.

## 7. Decisions already taken — do not re-litigate; flag if you believe one is wrong

- **Supabase CLI, not hand-rolled SQL runners.** `supabase start`, `supabase db reset`,
  `supabase migration up`, `supabase db push`; in CI through `supabase/setup-cli`. Name the exact
  commands and versions from the CLI's current docs in the design note; do not guess flags.
- **The seed for tests stays `pnpm run seed:test`.** `supabase/seed.sql` (18 electronics brands, the
  first shop's contacts) is not run by `db:rebuild`; moving it out of the default path belongs to
  `store-provisioning.md`.
- **No production project is created in this phase.** Production is created from this baseline
  afterwards, by the provisioning CLI.
- **Forward-only after the baseline.** From the baseline on, `supabase/AGENTS.md` applies unchanged.

## 8. Not in this phase

| Not built | Re-open when |
|---|---|
| Production project and production control plane | S3a is done; then `store-provisioning.md` |
| Shared multi-tenancy | `docs/planning/self-serve-store-creation.md` §6: about 8–10 paying stores |
| Data migration of the test project's rows into any other database | never needed: test data is disposable |
| Point-in-time restore drills, backups | before the first paying store goes live |

## 9. Owner actions

1. **Approve §4** (squash to a baseline) or choose B.
2. **The test project's database connection string**, for the one-time dump and for S3c: the owner
   runs the dump command the design note prints, or stores the string as the GitHub secret
   `SUPABASE_DB_URL`. Agents never read or write it (`AGENTS.md`, Deny).
3. **Docker Desktop running** on the machine that runs `pnpm db:rebuild` locally (CI needs nothing).

## 10. Not verified

- That `rls_auto_enable` is created by the platform rather than by hand.
- Whether the Supabase CLI's local stack matches the hosted project's Postgres major version (17)
  and extension versions; the design note checks `select version()` on both.
- Whether `supabase/setup-cli` plus `supabase start` fits the 20-minute job limit with image pulls;
  measure in S3a.
- Function bodies, policy expressions and grants: compared by name only so far.
