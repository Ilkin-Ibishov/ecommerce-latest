# Reproducible database — implementation notes

Spec: `docs/tasks/reproducible-database.md`. Design note: `docs/design-notes/reproducible-database-s3a.md`,
approved by the owner on 2026-11-30. Branch: `phase/reproducible-database` (PR #51).

## S3a round 1, part 1 — everything that needs no database access (2026-11-30)

Done: design note §6 steps 1 and 2. Steps 3–7 wait for the owner's `db pull`. **This branch must not
merge yet:** `supabase/migrations/` does not exist until the baseline is pulled.

- `supabase` 3.4.0 pinned exactly; `supabase init` config: `project_id` `ecommerce-latest`, Postgres
  17, `db.seed.enabled` false. The editor setting `init` added to `.vscode/settings.json` was reverted.
- `schema.sql` and all 79 migrations moved to `supabase/archive/pre-baseline/`, text unchanged: git
  reports 80 renames, all `R100`.
- The invariant checker maps archived files to their original paths, so every check still reads them
  in the same order and `baseline.json` entries still match.

## Where this differs from the design note, and why

| Design note | What was found or done |
|---|---|
| Commands from the v2 documentation | CLI v3 targets the **local** database unless `--remote` is given and asks before any hosted change. Commands below come from 3.4.0's own `--help` |
| `config.toml` | v3 writes `config.jsonc` |
| Add `supabase` to `onlyBuiltDependencies` | Not needed: 3.4.0 has no postinstall; its binaries are optional dependencies |
| `docker exec … psql` for the catalog | `supabase db query --file` can run it; `--read-only` exists for hosted targets |
| Fifteen tests read SQL files | **Fourteen.** `orders.test.ts` only names `schema.sql` in an error message, now reworded |
| One path constant per package | Paths edited in place: each test names its own fixed file, so a constant adds indirection only |
| Directory scans read the archive **and** new migrations, "so a later migration that undoes a fix is still caught" | **That claim was wrong.** These tests pick one file by name, so they never caught that. They now read the archive only. Later changes need the catalog snapshot |
| The owner types the database password | By its help, 3.4.0 may use the login token instead of a password. Type one only if asked; not verified |

`sec005-007-p2.integration.test.ts` **skips, rather than fails,** when its migration is missing, so a
wrong path would have passed CI unnoticed. Every test's status was therefore compared before and after.

## Tests touched

Deleted, renamed, skipped or weakened: none. Only file paths changed, from `supabase/…` to
`supabase/archive/pre-baseline/…`:

- store: `allow-negative-stock`, `invariant-stock-signals-schema`, `m1-schema-additions-migration`,
  `m2c-reservations-` `availability-view`, `bypass-and-fulfil`, `effective-status`, `fulfilment`,
  `order`, `public-grant` and `view-security`
- API: `sec001-migration-structure`, `sec002-sec004-migration-structure`,
  `sec005-007-p2.integration`, `variants-ledger-rls`
- `orders.test.ts`: error message only.

## Output

Each test's status, before and after the move. 22 matching files, dummy credentials and no
database, so some database tests cannot pass here:
```
before {"passed":125,"skipped":5,"failed":2} files: 22
after  {"passed":125,"skipped":5,"failed":2} files: 22
diff: none (same status for every test)
```
Invariant output before and after: identical. To prove the archive is still read, a table without
RLS was added to an archived migration, then removed:
```
FAIL  rls-on-new-tables                1 total, 1 new
      table "zz_probe" created without RLS in this file
FAILED: 1 new violation(s).
```
Full local checks:
```
pnpm run typecheck               exit 0
pnpm test:unit                   exit 0   Test Files  79 passed (79)   Tests  801 passed (801)
pnpm run audit:invariants        exit 0   All invariant checks passed.
pnpm install --frozen-lockfile   exit 0
```
`api-integration` and E2E were not run locally against a database. Docker was not running.
`pnpm-lock.yaml` adds the CLI and its dependencies. The lines it removes are existing packages at
the same versions, relabelled for the `@noble/hashes` peer.

## Owner's step: pull the baseline (once, from this worktree)

`migration repair` deletes these nine rows from the test project's migration history, including any
SQL stored in them. It does not change the schema. They are listed here as the record:

| Version | Name |
|---|---|
| 20261118153448 | `20261118120000_audit_log_tracked` |
| 20261118153503 | `20261118120200_set_user_role` |
| 20261118154140 | `20261118120100_users_keep_one_admin` |
| 20261118174222 | `20261118150000_users_keep_one_admin_hardening` |
| 20261128130716 | `m4b_admin_inbox_seen` |
| 20261128131043 | `orders_delivery_fee` |
| 20261128131045 | `set_order_delivery_fee` |
| 20261128131047 | `orders_fee_before_dispatch` |
| 20261128131130 | `site_settings_delivery` |

```
pnpm exec supabase login
pnpm exec supabase link jcvsnoiacrknzejouxah
pnpm exec supabase migration list --remote
pnpm exec supabase migration repair 20261118153448 20261118153503 20261118154140 20261118174222 20261128130716 20261128131043 20261128131045 20261128131047 20261128131130 --status reverted --remote
pnpm exec supabase db pull remote_schema --remote
pnpm exec supabase migration list --remote
pnpm exec supabase logout
```
Stop before `repair` if the first list differs from the table. Both `repair` and `db pull` ask for
confirmation, and the default answer is No. `db pull` writes the new files and records them in the
test project's history. `logout` removes the login token, so no agent can use it later.

## Blocked / Assumptions / Not verified

- **Blocked:** the baseline, auth and storage migration, catalog, `db:rebuild`, `schema-replay`, the
  control-plane chain and the anon probe all wait for the step above.
- **Assumed:** `db pull` needs the repair first, as the old history does not match the empty folder.
- **Not verified:** the commands above, checked only against `--help`; whether v3's `db pull`
  includes the `auth.users` trigger and storage policies (if so, the second migration must not
  repeat them); whether the invariant checks give false results on generated SQL.
- **Still to update with the snapshot:** `artifacts/supabase-types/README.md`,
  `docs/knowledgebase/supabase-projects.md` and the `schema.sql` item in `docs/STATUS.md`.
