# Reproducible database S3a, round 2: three corrections to round 1

Three small, exact changes on `phase/reproducible-database` (PR #51), on top of round 1. Nothing else.
Round 1's checker changes, `schema_security.test.sql` and the other new assertions were reviewed, and
their mutations were rerun. They stay as they are. Read `AGENTS.md` and part 7 of
`docs/audits/reproducible-database-notes.md`.

**Never write code that hides text from an invariant check** (splitting a string, changing its case,
building it at run time). When a check or a house rule conflicts with this prompt, stop on that item and
report the conflict in the notes. The round 1 prompt asked for something a house rule forbids, so that
conflict was the prompt's mistake. Hiding it from the check was the wrong way to resolve it.

## Rules for this run

- **Use no MCP tools at all.** Contact no hosted database: no `supabase login` or `link`, no
  `--remote`, no `db push`, `db pull` or `migration repair`.
- The **local** stack is running and built from the six migrations. Use only
  `pnpm exec supabase test db` and
  `docker exec -i supabase_db_ecommerce-latest psql -U postgres -d postgres`, with every write inside
  `begin; … rollback;`. Do not start, stop or reset the stack, and do not touch other containers.
- Read no `.env` file or credential, and nothing outside this checkout, except the temporary files
  you create yourself. Do not push, switch branches, stash, amend or rebase, or touch tags or
  `docs/inbox/`.
- Change only the two test files below, the notes, and any `INDEX.md` that `docs:index` rewrites.
  Do not change `check-invariants.mjs` or its allow lists. Start no sub-agents.

## 1. `supabase/tests/on_hand_insert_guard.test.sql`: put the role back

The new admin block ends with `reset role`. Before round 1, everything below it ran as `service_role`.
Now the four existing assertions from `an upsert without on_hand still works` to the end, and the two
inserts between them, run as `postgres`. The comment above them is false, and they no longer notice when
`service_role` loses its rights.

Add `set local role service_role;` on its own line directly above the comment
`-- Staff may not change prices and have no insert policy on stock_movements, …`.

## 2. Move the repair-setting assertion, and never name the setting

`.claude/skills/inventory-domain/SKILL.md` forbids naming the repair setting outside its own migration,
and `on-hand-repair-setting-isolation` enforces that. `'inventory.' || 'allow_on_hand_repair'` evades it.

- In `on_hand_insert_guard.test.sql`, remove both `select set_config('inventory.' || …)` lines and the
  assertion between them, `insert with stock is refused with allow_on_hand_repair true`. The plan
  becomes 13.
- In `on_hand_repair.test.sql`, add the replacement after `the repair writes no movement`, directly
  before `select * from finish();`. The plan becomes 9. Earlier in this file, `rebuild_on_hand()` repairs
  a real mismatch, which turns the setting on for the rest of the transaction. This tests the same rule
  through the only supported path. It must stay last. Say both in a comment, without naming the setting:
  ```sql
  select throws_ok(
    $$insert into public.product_variants (id, product_id, price, on_hand, is_default)
      values ('00000000-0000-4000-8000-0000000000b4', '00000000-0000-4000-8000-0000000000b1', 1, 100, false)$$,
    '55000', null, 'the repair does not let a variant be inserted with stock');
  ```

No file under `supabase/tests/` may then contain `allow_on_hand_repair`, whole or in pieces.

## 3. Notes

Append "S3a round 2, part 8" directly before "## Still to do in S3a", and add one line directly under
the part 7 heading saying that part 8 corrects it. Leave the rest of parts 1-7 unchanged. Part 8 says:
- what was wrong in round 1: the lost role, with the four assertions it weakened **by name**, and the
  string that evaded the check;
- that the assertion in item 2 was moved and renamed, with both names and both files;
- that part 7 says every new assertion was proven, but its table has 21 rows for 22 assertions:
  `the -5 row has basis 0 and average 0` had none. Mutation C below supplies it;
- the real command output, every deviation, and **Blocked / Assumptions / Not verified**.

## Proofs

Insert each mutation straight after the file's `begin;`. Run the whole file through `psql`, and
record the mutation SQL with every `not ok` line. Run each file unmutated too. Keep the mutated copies
in the operating system's temporary directory. They may name the setting. A mutation that rewrites a
function must raise an error when its `replace()` changes nothing.
- **A**, on `on_hand_insert_guard.test.sql`: `revoke update on public.product_variants from service_role;`.
  `an upsert without on_hand still works` and `and it updates the price` must fail. The later
  `permission denied` error, and any error that follows from it, are expected. Also run A on the
  round 1 file (`git show 308e469:supabase/tests/on_hand_insert_guard.test.sql`) and record that it
  catches nothing there.
- **B**, on `on_hand_repair.test.sql`: rewrite `trg_guard_variant_on_hand_insert()` so it skips the
  refusal when the repair setting is `true`. Only the new assertion must fail.
- **C**, on `variant_cost_basis.test.sql`: in `recompute_variant_cost(uuid, timestamptz)`, replace every
  `v_basis_qty := GREATEST(0, v_m.quantity_delta);` with `v_basis_qty := v_m.quantity_delta;`.
  `the -5 row has basis 0 and average 0` must fail.

If a result differs, report it as a finding. Do not change the assertion to fit.

## Definition of done

- `pnpm run typecheck`, `pnpm test:unit`, `pnpm run audit:invariants:strict` and
  `pnpm exec supabase test db` (5 files, 49 tests) pass. `pnpm run docs:index` has been run after the
  notes were written.
- `git grep -n "allow_on_hand_repair" -- supabase/tests` prints nothing. Record that.
- Three commits: item 1, item 2, then the notes. Each ends with exactly one trailer naming the model
  that did the work; do not use a Claude co-author line.
- Integration and E2E tests do not run here. Do not say they passed, or that CI proves any of this.
