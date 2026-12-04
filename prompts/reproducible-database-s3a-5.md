# Reproducible database S3a, round 5: the API step, silent skips and the CI job

Four exact changes on `phase/reproducible-database` (PR #51). Nothing else. Read `AGENTS.md`,
`supabase/AGENTS.md`, and sections 9.5-9.7 of `docs/design-notes/reproducible-database-s3a.md`.

**Never write code that hides text from a check** (a comment inside a statement, a split string, text
built at run time). Fixture strings in the new unit tests are the only exception: they are the input
that the checker must catch. When a check or a house rule conflicts with this prompt, stop on that item,
leave it uncommitted, and report the conflict in your final message.

**Write no notes, and do not paste or describe command output in any file.** The reviewer runs the
proofs and writes the notes.

## Rules for this run

- **Use no MCP tools at all.** Contact no hosted database: no `supabase login` or `link`, no
  `--remote`, no `db push`, `db pull` or `migration repair`. Do not run `pnpm run seed:test` or the API
  tests by hand: only the finished script may run them, with its guards in place.
- You may start, reset and stop **two local CLI projects only**: `ecommerce-latest` and
  `ecommerce-control-plane`. Never use `stop --all` or `stop --no-backup`. Never touch another
  container, volume or image, and never run any `docker … prune`. The machine has little free
  memory, so run one thing at a time. Stop any server you start.
- Read no `.env` file or credential. `supabase start` and `supabase status` print keys, so never put
  their output in a file or your final message. Read nothing outside this checkout, except the
  temporary files you create yourself. Do not push, switch branches, stash, amend or rebase, or touch
  tags or `docs/inbox/`.
- Change only the files named below. Add no dependency. Do not edit any migration, pgTAP file,
  existing test, seed, snapshot, `baseline.json` or `test.yml`. Start no sub-agents.

## 1. `scripts/db/rebuild.mjs`: four fixes

1. `runCli` must treat a missing exit status as a failure: `status: r.status ?? 1`. Today, a command
   killed by a signal can count as a success.
2. If stopping the control plane fails, print a filtered error (`printSafeError`) and set
   `process.exitCode = 1`. Do not hide an earlier error.
3. If `status` gives no `API_URL` or `ANON_KEY`, the message must end with
   `Run 'pnpm exec supabase stop' and try again.`
4. Remove the search for `skipping|already exists`. It cannot work: the CLI never prints Postgres
   notices. Item 3 replaces it.

## 2. The API step: `scripts/db/api-tests.mjs`

`rebuild.mjs` calls it last, after the anon probe. It exports one async function and has no
command-line entry point of its own. Each of the two scripts stays under 200 lines. `rebuild.mjs`
gains `--skip-api`, which leaves this step out. `--check` and `--skip-api` may be combined, in either
order. Any other argument still gives the usage line and exit code 2, before anything starts. The
usage line shows both flags. When this step has run, also print at the end that the local database now
holds test rows, and that `pnpm db:rebuild --skip-api` gives a clean one.

The URL and keys come from `rebuild.mjs`, which already reads them from `supabase status -o env`. Also
read `SERVICE_ROLE_KEY` there. **Check the guards first, and stop with a clear message before anything
else runs if one fails:**
- The URL's hostname must be `127.0.0.1` or `localhost`, checked here too.
- None of these files may exist: `.env`, `.env.test`, `scripts/.env`, `artifacts/api-server/.env`,
  `artifacts/api-server/.env.test`. They could supply hosted values. Check only that they exist, and
  never read them. The message must suggest `--skip-api`. This check must also run before the first
  chain starts, so that the script does not fail only after the rebuild.
- Nothing may accept a connection on port 5000 at `127.0.0.1` or `::1` (check both with
  `net.connect`). Otherwise the tests could reach another server that uses a hosted database.

**The child environment** is `process.env` without any name that matches
`/^(VITE_|SUPABASE_|CONTROL_PLANE_|PLATFORM_|STORE_|ULTRAMSG_|DATABASE_URL|BOOTSTRAP_|ADMIN_PHONE|API_URL|E2E_|OTP_|AUTH_|MESSAGING_)/i`
(Windows ignores the case of variable names), plus:
- `SUPABASE_URL` and `VITE_SUPABASE_URL` (the server reads the `VITE_` one first), `SUPABASE_ANON_KEY`
  and `VITE_SUPABASE_ANON_KEY`, and `SUPABASE_SERVICE_ROLE_KEY`
- `SESSION_SECRET`: `randomBytes(32).toString("hex")`, new each run
- `NODE_ENV=development`, `PORT=5000`, `API_URL=http://localhost:5000`, `NO_COLOR=1`
- the `test.yml` toggles, all `1`: `SEC001_FIXED`, `P1_FIXED`, `P2_FIXED`, `OTP_VERIFY_FIXED`,
  `E2E_DISABLE_AUTH_RATELIMIT` and `E2E_DISABLE_GLOBAL_RATELIMIT`. Remove `FORCE_COLOR`, because it
  overrides `NO_COLOR`.

**Then, in order.** Stop at the first failure, except that both test runs (5 and 6) always run:
1. `pnpm run seed:test`. Print its `Seed complete` line.
2. `pnpm --filter @workspace/api-server run build`.
3. Start the server: `spawn(process.execPath, ["--enable-source-maps", "./dist/index.mjs"])` without a
   shell, with `cwd` `artifacts/api-server` and its output in a file in a new temporary folder. Wait at
   most 30 seconds for `GET http://localhost:5000/api/healthz` to succeed. Fail at once if the process
   exits. A `finally` block must stop the server and wait for it to exit, after a failure too.
4. **The standing admin.** The hosted test project has an admin with the phone `+994550000001`. The
   serial tests sign in as that user, and the database refuses to demote its last admin. Create it
   only here, never in the seed: CI runs the seed against the hosted project. Sign in through the app
   the way `artifacts/api-server/tests/helpers/auth.ts` does (`/api/dev/mock-otp`, then
   `/api/auth/otp/verify`). Never print the response or its tokens. Then run this in the **local**
   container through `docker exec -i … psql -X -q -At -v ON_ERROR_STOP=1`, the way `readCatalog` does:
   ```sql
   update public.users set role = 'admin' where phone = '+994550000001' returning role;
   ```
   Its output must be exactly one line, `admin`. Anything else is a failure. Put a comment above the
   step with the reason, and say that this phone has a known test code, so it must never be created as
   an admin on a hosted database.
5. `pnpm exec vitest --run --project api-integration --project env-validation --maxWorkers=2 --minWorkers=1`
6. `pnpm --filter @workspace/api-server exec vitest --run --config vitest.config.serial.ts`

**Check the results of 5 and 6, not only their exit codes.** Many tests skip themselves when the
server is unreachable, so a run in which the server died would otherwise pass. Read each run's
`Tests  … passed | … skipped (total)` line. A run fails if it has no such line, if it has a failed
test, if nothing passed, or if it skipped more than its limit: **5 for run 5, and 0 for run 6**. Put the
limits in named constants. A comment lists the five: four in `coupons.test.ts`, whose setup fails (they
skip in `test.yml` too), and the live control-plane check in `sec005-007-p2`. Print both lines. After
each run, also check that the server is still running, and fail if it is not.

On a failure, print the last 150 lines of that command's output and the last 40 lines of the server
log. **Before printing anything, replace every key, token and secret:** the anon key, the service key
and `SESSION_SECRET` by value, and any text that looks like a JWT (`eyJ…`) or a Supabase key
(`sb_secret_…`, `sb_publishable_…`). Build every shell command from constants only: no argument,
temporary path or environment value may reach a shell string.

## 3. `scripts/audit/check-invariants.mjs`: silent skips and hidden comments

**New check, `no-silent-skips-in-migrations`.** It reads only the migrations in
`supabase/control-plane/supabase/migrations/`, and those in `supabase/migrations/` whose timestamp is
`20261130061537` or later. The archived migrations map to `supabase/migrations/` paths with earlier
timestamps, so they are not read. It ignores `--` comments, without moving any line, and reports the
line of each match, whatever the letter case and across line breaks:
- `IF EXISTS` or `IF NOT EXISTS` in a DDL statement: `create …`, `drop …`, `alter …`, or a column or
  constraint clause of `alter table` (`add column if not exists`, `drop constraint if exists`, …).
- `IF [NOT] EXISTS (SELECT … FROM …)` where the first table is a catalog: `pg_…`, `pg_catalog.…` or
  `information_schema.…`. This is how old migrations skipped an existing policy or constraint.

Other plpgsql, such as `IF EXISTS (SELECT 1 FROM public.users …)`, must not match. The baseline has 11
lines with `IF [NOT] EXISTS` and must give 0 hits. `why`: the chain always starts from empty and the
history records what has run, so a skip can only hide a conflict. Postgres reports one only as a
notice, and the CLI does not print it. A skipped policy is the likely cause of the weaker receipt
policy (main notes, part 3).

**`readableSql`: no comment inside a statement may hide text.** In round 3, `insert/*seed*/into` hid a
forbidden insert from a check. Replace each block comment with one space **when it is on one line and
contains no quote (`'`, `"`) and no `;`**. This limit keeps a string such as `'image/*'` from hiding the
code after it. Line numbers must not move. Say this in the comment above the function.

**Tests:** a new file, `artifacts/store/src/__tests__/invariant-silent-skips.test.ts`, under 200 lines,
in the style of `invariant-definer-grants.test.ts` (temporary fixture trees, never the real
repository's files, except for the baseline test). It covers:
- reported: `create table if not exists`, `create unique index concurrently if not exists`,
  `drop policy if exists`, `alter table if exists`, `add column if not exists`,
  `drop constraint if exists`, a statement with a line break between `if` and `not exists`, a `do` block
  that creates a policy after `if not exists (select 1 from pg_policies …)`, and one that reads
  `information_schema.columns`;
- reported in a control-plane migration;
- not reported: the same text in a `--` comment, in a migration before the baseline, in an
  `archive/pre-baseline` migration, and `if exists (select 1 from public.users …)` in a function;
- the real baseline gives 0 hits;
- `insert/*x*/into public.stock_movements …` in a fixture file called `reservations.test.sql` is
  reported by `reservations-are-not-movements`, and so is a plain insert on a line after the string
  `'image/*'`.

## 4. `.github/workflows/schema-replay.yml`

One job, `schema-replay`, on `ubuntu-latest`, with `timeout-minutes: 20`. It uses no secrets, and only
`permissions: contents: read`.
- Triggers: `push` to `main`; `workflow_dispatch`; and `pull_request` to `main` with these paths:
  `supabase/**`, `scripts/db/**`, `scripts/seed-test-data.ts`, `package.json`, `pnpm-lock.yaml` and
  `.github/workflows/schema-replay.yml`
- `concurrency`: group `schema-replay-${{ github.ref }}`, with `cancel-in-progress: true`. Each run has
  its own database, so it does not use the group in `test.yml`.
- Steps: the same checkout, pnpm and Node actions as the `unit` job in `test.yml`, with Node 24. Then
  `pnpm install --frozen-lockfile`, and `pnpm db:rebuild --check`. Do not add `supabase/setup-cli`: the
  CLI is a pinned devDependency.
- A short comment at the top says what the job proves (every step of `db:rebuild`) and what it does
  not: nothing about the hosted project, and E2E tests do not run on this database.

## What the reviewer will break

The scripts must catch each of these on their own. Commit none of them, and leave none in the tree or
the database:
- each guard: an `.env` file, a non-loopback URL, and port 5000 in use, on IPv4 and on IPv6
- a failing seed; a server that exits at start, that never becomes healthy, or that dies during the
  tests; a failing API test; a test that skips itself; and a missing or double promotion. The server
  must be stopped each time
- a key or token in any printed output
- `--skip-api` alone and with `--check`, both orders, and an unknown flag
- each new pattern in the checker, in both migration folders

If a tool behaves differently from this prompt, follow the tool and say so in your final message.

## Definition of done

- `pnpm run typecheck`, `pnpm test:unit`, `pnpm run audit:invariants:strict` and
  `pnpm db:rebuild --check` pass, one at a time. The last one now includes the API step.
- Four commits, one per item. Each ends with exactly one trailer naming the model that did the work;
  do not use a Claude co-author line.
- At the end, no server is running, only the store stack is up, and `git status --short` prints
  nothing.
- Your final message says only which commands you ran and their exit codes, any difference in how a
  tool behaved, and any conflict. E2E tests do not run here, and CI has not run the new workflow.
