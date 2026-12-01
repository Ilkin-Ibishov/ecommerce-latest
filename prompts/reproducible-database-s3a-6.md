# Reproducible database S3a, round 6: the second audit's findings

Four exact changes on `phase/reproducible-database` (PR #51). Nothing else. An independent audit of
`0533ee3..9f4e749` found ten problems, numbered F1-F10 below. The reviewer checked F1, F2, F3 and F5
against the code. Read `AGENTS.md` and `supabase/AGENTS.md`.

**Never write code that hides text from a check.** Fixture strings in the unit tests are the only
exception: they are the input that the checker must catch or ignore. If a check or a house rule
conflicts with this prompt, stop on that item, leave it uncommitted, and report the conflict in your
final message. **Write no notes, and do not paste or describe command output in any file.**

**Keep every existing comment that gives a reason, a limit or a warning.** The last fix round deleted two
to stay under 200 lines: the list of allowed skips, and the warning never to create the standing admin
on a hosted database. Both must still be there at the end. If a file would pass 200 lines, move code
into a module as item 1 says. Do not delete comments or squeeze several statements onto one line.

## Rules for this run

- **Use no MCP tools at all.** Contact no hosted database: no `supabase login` or `link`, no
  `--remote`, no `db push`, `db pull` or `migration repair`. Run the seed and the API tests only through
  `pnpm db:rebuild --check`.
- That command may start, reset and stop the local projects `ecommerce-latest` and
  `ecommerce-control-plane`. Touch no other container, volume or image. Run one thing at a time: the
  machine has little free memory.
- Read no `.env` file or credential, and nothing outside this checkout. Do not push, switch branches,
  stash, amend, rebase, reset or revert, or touch tags or `docs/inbox/`. Start no sub-agents.
- Change only the files named below. Add no dependency. Do not change `baseline.json`, a snapshot,
  `test.yml`, the seed, or any test not named here.

## 1. `scripts/db/`: never reach a hosted database, and show the real error

New file `scripts/db/redact.mjs`: move `sanitize` there from `api-tests.mjs`, and use it in both
scripts. Every file in `scripts/db/*.mjs` stays under 200 lines.

- **F1, `api-tests.mjs`.** Port 5000 is checked only before the seed and build, and any server that
  answers `/api/healthz` counts as ours. If another server with hosted credentials starts meanwhile, the
  script sends it the admin's sign-in, which writes to its database.
  - Check the port on both addresses again, directly before `spawn`. Keep the first check.
  - The server is ready only when **our child's own log file** contains `Server listening`, our child is
    still running, and `/api/healthz` succeeds. `src/index.ts` logs that line only after it has the
    port. Check the log first: **send no request to port 5000 before that line appears.** Say why in a
    comment. If our child exits, fail with its log, as now.
- **F2, `api-tests.mjs`.** Add `DOTENV_` to the filtered names. With `DOTENV_CONFIG_PATH` and
  `DOTENV_CONFIG_OVERRIDE` set, the seed's `dotenv/config` replaces the local URL and key, so the seed
  can write to a hosted project. Add a short comment with this reason.
- **F9, `rebuild.mjs`.** Add `--workdir .` to all five store commands (start, reset, migration up, test
  and status). Otherwise they follow `SUPABASE_WORKDIR`, and can replay another worktree's chain.
- **F8, `rebuild.mjs`.** `printSafeError` drops every line that contains `key`, so a failed start hides
  errors such as `duplicate key value violates unique constraint`. Print every line, and replace only
  the secret values. In `redact.mjs`, export `redactText(text)`, which replaces:
  - JWTs (`eyJ…`) and `sb_secret_…` / `sb_publishable_…` values, as `sanitize` does now. `sanitize` calls
    it after replacing the known values;
  - the value after `=` or `:` when the name before it ends in `KEY`, `KEY_ID`, `SECRET`, `TOKEN` or
    `PASSWORD`, in any case. The name may contain letters, digits, spaces and `_`, such as
    `S3_PROTOCOL_ACCESS_KEY_SECRET="…"`, `Secret Key: …` and `"jwt_secret": "…"`. The value may be
    quoted;
  - the password in a URL, such as `postgresql://postgres:<password>@127.0.0.1`.

  Postgres errors must stay readable: `duplicate key value violates unique constraint "x"`,
  `Key (slug)=(terms) already exists.` and `foreign key constraint "y"` must not change. Pass the output
  of failed `start`, `reset`, `migration up`, `test db`, `status` and stop commands, and of a failed
  catalog query, through `redactText`. This includes text that becomes part of an error message. A
  failed `status` still prints no value of any key.

## 2. `no-silent-skips-in-migrations` (F3) and its tests (F7)

In `scripts/audit/check-invariants.mjs`, change only this check. `readableSql` stays as it is.

- **Report these too.** The committed check misses all of them:
  ```sql
  alter table public.t drop if exists c;
  do $$ begin create policy p on public.t for select using (true); exception when duplicate_object then null; end $$;
  do $$ begin create type public.s as enum ('a'); exception when duplicate_object then null; end $$;
  do $$ begin if (select count(*) from pg_policies where policyname = 'p') = 0 then create policy p on public.t for select using (true); end if; end $$;
  do $$ begin if to_regclass('public.t') is null then create table public.t (id int); end if; end $$;
  ```
  So: `drop` may be followed directly by `if exists`, like `add`. Any `duplicate_<word>` condition in an
  exception handler is a match, also after `or`. A catalog in the first `from` of any `if (select …)`
  condition is a match, with or without `[not] exists`. So is a call to a `to_reg…` function such as
  `to_regclass` or `to_regtype` inside an `if` condition. Plain plpgsql about public tables, such as
  `if (select count(*) from public.users) = 0`, must not match. The real baseline must still give 0 hits,
  and so must every current migration in both chains. If one of these rules matches a current
  migration, stop and report it.
- **Do not report text inside a comment,** including block comments with several lines, with a `;` or a
  quote, and nested ones. Today these two fail: `/*\n Rollback: DROP TABLE IF EXISTS public.t;\n*/` and
  `/* rollback: drop table if exists public.t; */`. Replace `stripLineComment` with one scanner over the
  whole file. It replaces comments with spaces, keeps every line break, and does not treat comment
  markers inside `'…'` strings or `"…"` identifiers as comments, even across lines. Doubled quotes
  (`''` and `""`) stay inside. An apostrophe inside a comment does not start a string. A comment
  between two words still separates them, so `drop table /* don't */ if exists public.t;` is reported.

In `artifacts/store/src/__tests__/invariant-silent-skips.test.ts`:
- Add a reported case for each form above, for `drop table /* don't */ if exists public.t;`, and for a
  real skip after a multi-line block comment, with its line number. Add "not reported" cases for both
  comments above, a nested block comment, a `-- don't` comment followed by plain SQL, a string that
  contains `/*` and ends before a later comment, and `if (select count(*) from public.users) = 0`. Each
  new reported case requires `FAIL … 1 total` and the line number.
- **F7.** The `'image/*'` test cannot fail: its SQL has no closing `*/`, so a careless regex still
  reports the insert. Add `select 1 /* c */;` on a new line after its insert. Add a one-line test:
  `select 'image/*'; insert into public.stock_movements (id) values (gen_random_uuid()); select 1 /* c */;`,
  also reported by `reservations-are-not-movements`.
- Keep every existing test and its name. If the file would pass 200 lines, put the new cases in a second
  file, `invariant-silent-skips-forms.test.ts`.

## 3. `.github/workflows/schema-replay.yml` (F4, F10)

- **F4.** A second push to `main` cancels the first one's replay, so a broken commit may never be
  checked. Cancel only for pull requests. Give each push its own group, using `github.sha`, because
  GitHub keeps only one pending run per group. Pull requests keep one group per ref. A manual run must
  neither cancel a push run nor replace a pending one.
- **F10.** Add these `pull_request` paths: `artifacts/api-server/**`, `lib/**`, `vitest.workspace.ts` and
  `pnpm-workspace.yaml`. The job runs the API tests and limits how many may skip, so a change there can
  break it. Say this in the header comment.

## 4. The default rows (F5, F6)

- **F5, `supabase/tests/default_rows.test.sql`.** `trg_counter_sale_payments_sum` and
  `trg_counter_sales_has_payments` run only at commit, and this test rolls back. D5 can therefore pass
  when no cash sale could be committed. After D5's `reset role`, add one assertion:
  `lives_ok($$set constraints all immediate$$, 'D5: the sale passes the checks that run at commit')`.
  The plan becomes 6. Say why in a comment. Change nothing else in the file.
- **F6, the header of `supabase/migrations/20261201100000_restore_default_rows.sql`.** It does not name
  every row left out. Name them all, with the reason for each group:
  - `contact_phone`, `contact_email`, `contact_city`, `instagram_url`, `facebook_url` and
    `telegram_url`: the first shop's contact details, or links that belong to each shop;
  - the three `announcement_message_…` rows: they promise the first shop's free delivery over 100 AZN;
  - `installment_months`: no code reads it;
  - `free_delivery_threshold`: `20261118170300` deleted it.

  The header may now have up to 14 lines. **Change only comments:** the four `INSERT` statements stay
  exactly the same. This file is not on `main` and has not been applied to the hosted project, so
  editing it is allowed. No other migration changes.

## Definition of done

- `git grep -nE "NEVER create it as an admin|Run 5 skips four tests" -- scripts/db` finds both comments.
- `pnpm run typecheck`, `pnpm test:unit`, `pnpm run audit:invariants:strict` and
  `pnpm db:rebuild --check` pass, one at a time. The last one now reports `Files=8, Tests=91`, and the
  snapshots do not change.
- Four commits, one per item. Each ends with exactly one trailer naming the model that did the work;
  do not use a Claude co-author line.
- At the end, no server is running, only the store stack is up, and `git status --short` prints
  nothing.
- Your final message says only which commands you ran and their exit codes, any comment you removed or
  changed, and any conflict.
