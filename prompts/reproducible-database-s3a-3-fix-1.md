# Reproducible database S3a, round 3 fix: remove the hidden text and split the test

One small change on `phase/reproducible-database` (PR #51): two pgTAP files. The migration,
`default_rows.test.sql` and the seven store tests from round 3 stay as they are. Read `AGENTS.md`
(Deny) and `.claude/skills/inventory-domain/SKILL.md`.

## What was wrong

- `supabase/tests/reservations.test.sql` writes `insert/*seed*/into` and `insert/*test*/into`. The
  comments hide three lines from `reservations-are-not-movements`. With plain `insert into`, the check
  fails on lines 28, 170 and 177. The round 3 prompt had a conflict: it used this file name, and it
  asked for rows in `stock_movements`. **The builder had to stop and report it, not hide the text.**
- The file has 256 lines. The limit is 200.
- The notes (`0e3c825`) did not match the code or the database, so they were reverted. **Write no notes
  in this round, and do not describe test output in any file.** The reviewer runs the proofs and writes
  the notes.

**Never write code that hides text from a check**: no comments inside a statement, split strings, changed
case, odd spacing, dynamic SQL or text built at run time. If a check fails on correct code, stop, leave
the code plain and uncommitted, and report the conflict in your final message.

## Rules for this run

- **Use no MCP tools at all.** Contact no hosted database: no `supabase login` or `link`, no
  `--remote`, no `db push`, `db pull` or `migration repair`.
- The local stack is running with all seven migrations. Use only `pnpm exec supabase test db` and
  `docker exec -i supabase_db_ecommerce-latest psql -U postgres -d postgres`, with every write inside
  `begin; … rollback;`. Do not start, stop, reset or migrate the stack, and do not touch other
  containers.
- Read no `.env` file or credential, and nothing outside this checkout. Do not push, switch branches,
  stash, amend, rebase, reset or revert, or touch tags or `docs/inbox/`.
- Change only the two test files below. Do not change `check-invariants.mjs`, `baseline.json`, a
  migration, or any other test. Start no sub-agents.

## 1. `supabase/tests/negative_stock.test.sql` (new)

Move all nine C7 assertions here, unchanged except for removing the `C7: ` prefix from their names:
the six column checks, the `ST001` refusal, the accepted movement and the override flag. `plan(9)`. This
file is about the stock ledger, not reservations, so it writes plain
`insert into public.stock_movements`, as `on_hand_repair.test.sql` and `variant_cost_basis.test.sql` do.
Use its own fixtures (one product, one variant without stock). End with the usual
`select * from finish();` and `rollback;`. Remove C7's variant, `…0007`, from `reservations.test.sql`.

## 2. `supabase/tests/reservations.test.sql`

- The C7 block is gone, so the plan is `plan(27)`. Keep the names of the other assertions.
- Replace the fixture insert with four `set_variant_stock_safe` calls in one statement. This is the
  normal way to set stock, and the function writes the ledger row itself:
  ```sql
  select public.set_variant_stock_safe(v.id, v.qty)
  from (values
    ('00000000-0000-4000-8000-000000000001'::uuid, 1::numeric),
    ('00000000-0000-4000-8000-000000000002'::uuid, 5::numeric),
    ('00000000-0000-4000-8000-000000000008'::uuid, 5::numeric),
    ('00000000-0000-4000-8000-000000000009'::uuid, 5::numeric)
  ) as v(id, qty);
  ```
  Its result rows are printed before the first assertion. If `supabase test db` cannot parse the file
  because of them, wrap the statement in `do $$ begin perform … ; end $$;`. This is not dynamic SQL.
- Replace the comment above it with one line that says why: stock is set through the supported
  function, and no reservation code or test writes to the ledger directly.
- C6, staff and customer: count only the six fixture reservations, by their `id`. Both counts must use
  the same filter. Today they count every row, so a database with other reservations fails the staff
  assertion.
- `reservation_number` is unique, so give the fixtures the prefix `PGTAP-` instead of `RES-`.
- The file must have fewer than 200 lines. If it does not, put array or row values on shared lines.
  Do not remove or merge an assertion.

## Definition of done

- `git grep -nE "insert/\*|/\*[^*]*\*/ *into" -- supabase/tests` prints nothing, and so does
  `git grep -nE "stock_movements" -- supabase/tests/reservations.test.sql | grep -i insert`.
- `pnpm run audit:invariants:strict` passes, and so does `pnpm exec supabase test db`: 8 files, 90 tests.
- One commit with only these two files. It ends with exactly one trailer naming the model that did the
  work; do not use a Claude co-author line.
- Your final message says only which commands you ran and their exit codes, and any conflict. Do not
  paste or describe their output.
