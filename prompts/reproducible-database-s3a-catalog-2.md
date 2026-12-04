# Reproducible database S3a: `catalog.sql` round 2

A small fix round on branch `claude/s3a-catalog-77dfda`. Nothing else. Read `AGENTS.md`,
`prompts/reproducible-database-s3a-catalog.md`, `scripts/db/catalog.sql` and
`docs/audits/reproducible-database-catalog-notes.md`.

## Rules for this run

The section "Rules for this run" in the round 1 prompt applies in full, as does "If a check or a house
rule conflicts with this prompt, or an item below turns out to be wrong, stop on that item and report it
in the notes. **Never write code that hides text from a check.**" Do only the work in this file; do not
redo round 1. In addition:

- Name probe objects `zzp_*`. The one exception is the domain in probe 1, which is `public.d`.
- The local database now holds seed test rows. They are data, so they do not affect the catalog.
- This computer is low on memory. Run `typecheck`, `test:unit` and the audit one at a time.

## Changes to `scripts/db/catalog.sql`

A. Domain default: replace `'default ' || t.typdefault` with
   `'default ' || pg_catalog.pg_get_expr(t.typdefaultbin, 0)`.

B. Domain constraints: add `and c.contype <> 'n'` after `c.contypid = t.oid`, so `not null` prints once.

C. Empty ACLs: in the last block, use `from acls a left join lateral pg_catalog.aclexplode(a.acl) x on true`,
   and wrap the existing `string_agg(...)` in `coalesce(..., 'none')`. Keep its ordering.

D. Type grants: in `acls`, add `grant type` for domains and enums (`t.typtype in ('d', 'e')`) in `schemas`,
   with `coalesce(t.typacl, pg_catalog.acldefault('T', t.typowner))`. Name them as the `enum` and `domain`
   blocks do. Do not filter out extension-owned types.

E. Header. Comment text only; add no new kinds.
- Line 1 must not say "every".
- Replace "Grants included" with the grants the query really compares: schemas, relations, columns,
  sequences, functions, domains and enums, and the default privileges of `postgres`.
- Say that only relations and functions owned by extensions are left out. The other blocks do not filter
  them.
- Also list these as left out: `supabase_realtime_messages_publication`; default privileges of roles other
  than `postgres`; collations of domains and columns; table storage options; partition keys; and the
  difference between a publication column list that names every column and no list.

With A to D, the unchanged database gains exactly 2 rows, both `grant type`, and nothing else changes.
`catalog.sql` must stay under 200 lines.

## Probes

Run each with the round 1 query (`git show bad177c:scripts/db/catalog.sql`) and with the new one. Each
probe is one `begin; … rollback;`: setup, catalog query (the baseline), change, catalog query again.

1. Domain default binding. Setup: schemas `zzp_a` and `zzp_b`, each with its own function `f()`; then
   `set local search_path = zzp_a`, `create domain public.d as int default f()`, `reset search_path`.
   Change: drop the domain and create it again the same way under `zzp_b`. Expect: round 1 shows 0 changed
   lines; the new query shows the default changing from the `zzp_a` function to the `zzp_b` function.
2. The same domain, created under two search paths. Setup: enum `public.zzp_e`; then under
   `search_path = public`, a domain over it with a default. Change: drop the domain and create it again,
   identical, under `search_path = ''`. Expect: the new query shows no difference.
3. † `alter default privileges for role postgres revoke execute on functions from public, postgres;` with
   no schema. Expect: round 1 shows 0 changed lines; the new query shows 1, with `none`.
4. `revoke usage on type ... from public`, once for a domain and once for an enum that the setup created.
   Expect: round 1 shows 0; the new query shows 2 changed lines each.
5. Control: a domain `int not null default 5`; the change drops it and creates the same again. Expect: no
   difference, and `not null` prints once.
6. Unchanged database: against round 1, exactly the 2 `grant type` rows are added. Run the new query
   twice; the output must be identical.

† is the same exception as in round 1: this probe changes something it did not create, inside the rolled
back transaction. A probe that does not give the expected result is a finding. Report it; do not change
the probe to fit. At the end, run the new query again and show that its output equals the output from
before the probes.

## Notes

In `docs/audits/reproducible-database-catalog-notes.md`, leave the round 1 text as it is. Add one line
under its title that points to the new section, and append a "Round 2" section with:
- what changed, every test touched by name (or "None") and each deviation;
- two corrections to round 1: the `table` rows that changed were 51, not 52; and the earlier diffs and probe
  samples were retyped summaries, not command output;
- for these probes, real pasted output, shortened only where you mark it, and how you counted lines;
- the real output of the three checks;
- **Blocked / Assumptions / Not verified**, including that the query was not run on the hosted project and
  that integration and E2E tests were not run.

Keep the whole notes file under 200 lines.

## Definition of done

- `pnpm run typecheck`, `pnpm test:unit` and `pnpm run audit:invariants:strict` pass.
- Two commits: the query, then the notes. Each ends with exactly one trailer naming the model that did the
  work; do not use a Claude co-author line.
- No other file changes. Do not push.
