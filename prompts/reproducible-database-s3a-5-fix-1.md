# Reproducible database S3a, round 5 fix: complete the new check, and show every failure

Three small, exact changes on `phase/reproducible-database` (PR #51), on top of round 5. Nothing else. The
workflow, the guards, the standing admin, the skip limits and the redaction were reviewed, and broken one
at a time. They stay as they are. Read `AGENTS.md`.

**Never write code that hides text from a check.** Fixture strings in the unit tests are the only
exception: they are the input that the checker must catch. If a check or a house rule conflicts with this
prompt, stop on that item, leave it uncommitted, and report the conflict in your final message. **Write
no notes, and do not paste or describe command output in any file.**

## Rules for this run

- **Use no MCP tools at all.** Contact no hosted database: no `supabase login` or `link`, no
  `--remote`, no `db push`, `db pull` or `migration repair`. Run the seed and the API tests only through
  `pnpm db:rebuild --check`.
- That command may start, reset and stop the local projects `ecommerce-latest` and
  `ecommerce-control-plane`. Touch no other container, volume or image. Run one thing at a time: the
  machine has little free memory.
- Read no `.env` file or credential, and nothing outside this checkout. Do not push, switch branches,
  stash, amend, rebase, reset or revert, or touch tags or `docs/inbox/`. Start no sub-agents.
- Change only `scripts/audit/check-invariants.mjs` (only the new check),
  `artifacts/store/src/__tests__/invariant-silent-skips.test.ts`, `scripts/db/api-tests.mjs` and
  `scripts/db/rebuild.mjs`. Each file except the checker stays under 200 lines. Do not change
  `baseline.json`, a migration or any other test.

## 1. `no-silent-skips-in-migrations`: the forms it misses

Each of these was tried against the committed checker, and it missed all of them:
```sql
alter type public.s add value if not exists 'x';
create materialized view if not exists public.m as select 1 as a;
create foreign table if not exists public.f (a int) server s;
create server if not exists s foreign data wrapper w;
create statistics if not exists st on a, b from public.t;
create local temporary table if not exists t2 (a int);
select '--'; drop table if exists public.t;
do $$ begin if not exists (select count(*) from pg_policies) then null; end if; end $$;
```
- Do not list object types. A `create`, `drop`, `alter` or `add` keyword, followed by one to four plain
  words and then `if exists` or `if not exists`, is a match. `add if not exists` (with no word between)
  stays a match too. Nothing but whitespace may come between the words, so a match can never cross a
  parenthesis, a quote, a semicolon or another statement. Plain plpgsql, such as
  `… begin if exists (select 1 from public.users …)`, must still not match. Neither may any line of the
  baseline.
- A `--` inside a single-quoted string on the same line does not start a comment. Remove a comment only
  from the first `--` outside a single-quoted string. Keep `''` inside a string working. Line numbers
  must not move.
- In the catalog pattern, the select list may contain function calls, such as `count(*)` or
  `max(a.b)`, but never a nested `select` or a `;`. The first table after its `from` decides, as it does
  now. Both `pg_…` tables and quoted `"pg_catalog"."pg_class"` must still match.

## 2. `invariant-silent-skips.test.ts`: tests that cannot pass without the check

The output names every check, even the ones that pass, so
`expect(r.stdout).toContain("no-silent-skips-in-migrations")` proves nothing. With the new check
switched off, two tests that should fail still pass: the line-break test and the control-plane test.
Their SQL also creates a table without RLS, and a different check fails instead.

- In each "reports" test for the new check, require the exact result and the reported line:
  `toMatch(/FAIL\s+no-silent-skips-in-migrations\s+1 total/)`, and the file path with its line number,
  such as `20261201000000_t.sql:1`, as the checker prints it. In the last two tests, do the same for
  `reservations-are-not-movements`.
- Where a fixture creates a table, also enable RLS on it, so that only the new check can fail.
- Add every form in item 1 as a reported case, one test per form (`it.each` is fine). Add three
  "not reported" tests: a `-- … drop table if exists …` comment after a string that contains a quote
  (`select 'it''s'; -- drop table if exists t;`), plain `create` and `drop` statements, and `if exists`
  on a public table directly after `begin`. Add a test that a reported statement on line 3 of a file is
  reported with line 3.
- Keep every existing test and its name. No test may become weaker.

## 3. The API step: show every failure, and keep one list

- **The server log after a failed admin step.** Today, if `mock-otp`, `otp/verify`, the role update or
  its result check fails, the script stops without showing the server log. Show it, redacted, the same
  way as the other failures, and only once for each failure. Never print a response body or a token.
- **Both test outputs.** If both test runs fail, the script shows only the output of run 5. Show the
  output of each failed run, then the server log once, and name each failed run and its reason in the
  final error.
- **One list of env files.** `FORBIDDEN_ENV_FILES` is written in both scripts. Export one function,
  `assertNoEnvFiles()`, from `api-tests.mjs`, and call it from both scripts: before the first chain
  starts (unless `--skip-api` is given), and again in the API step.
- **`stopServer`:** clear its 5-second timer when the server exits. Today it keeps the script waiting
  after a successful run. After `SIGKILL`, also wait for the exit. Treat a server that was stopped by a
  signal (`signalCode`) as stopped, in `stopServer` and in the checks that the server is still running.

## Definition of done

- `pnpm run typecheck`, `pnpm test:unit`, `pnpm run audit:invariants:strict` and
  `pnpm db:rebuild --check` pass, one at a time.
- Two commits: items 1 and 2 together, then item 3. Each ends with exactly one trailer naming the model
  that did the work; do not use a Claude co-author line.
- At the end, no server is running, only the store stack is up, and `git status --short` prints
  nothing.
- Your final message says only which commands you ran and their exit codes, and any conflict.
