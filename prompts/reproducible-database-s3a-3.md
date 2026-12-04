# Reproducible database S3a, round 3: default rows, and finding 8

Three small, exact changes on `phase/reproducible-database` (PR #51). Nothing else. Read `AGENTS.md`,
`supabase/AGENTS.md`, `.claude/skills/inventory-domain/SKILL.md` and sections 9.1 and 9.2 of
`docs/design-notes/reproducible-database-s3a.md`.

**Never write code that hides text from an invariant check** (splitting a string, changing its case,
building it at run time). When a check or a house rule conflicts with this prompt, stop on that item and
report the conflict in the notes.

## Rules for this run

- **Use no MCP tools at all.** Contact no hosted database: no `supabase login` or `link`, no
  `--remote`, no `db push`, `db pull` or `migration repair`.
- The **local** stack is running and built from the first six migrations. Use only
  `pnpm exec supabase migration up` (once, when the proofs say so), `pnpm exec supabase test db`, and
  `docker exec -i supabase_db_ecommerce-latest psql -U postgres -d postgres`, with every write inside
  `begin; … rollback;`. Do not start, stop or reset the stack, and do not touch other containers.
  If the applied migration is wrong, stop and report it. The reviewer resets the database.
- Read no `.env` file or credential, and nothing outside this checkout, except the temporary files
  you create yourself. Do not push, switch branches, stash, amend or rebase, or touch tags or
  `docs/inbox/`.
- Change only the files named below, the notes, and any `INDEX.md` that `docs:index` rewrites. Do not
  change `check-invariants.mjs`, `baseline.json`, any existing migration, anything under
  `supabase/archive/`, or any existing pgTAP file. Start no sub-agents.

## 1. `supabase/migrations/20261201100000_restore_default_rows.sql`

A header comment of at most 8 lines: what was lost (the squash copied the schema and no rows), where
each row comes from, that existing rows are never changed, and that the first shop's contact values are
left out on purpose. Then four inserts, with the values copied from the archived files, in
`supabase/archive/pre-baseline/migrations/`:

| Table | Rows | Source (file name starts with) | Conflict |
|---|---|---|---|
| `public.site_settings` | `(id)` `'00000000-0000-0000-0000-000000000001'` | `20260611163907` | `(id)` |
| `public.payment_methods` | all four | `20261113230100` | `(code)` |
| `public.pages` | all three | `20260608211548` | `(slug)` |
| `public.store_settings` | only `low_stock_threshold` from `20260606110418`, and all four from `20261113231300` | both | `(key)` |

Each ends in `on conflict (…) do nothing`. No other rows, no `update` or `delete`, no DDL.

## 2. Two new pgTAP files in `supabase/tests/`

Follow the style of `on_hand_insert_guard.test.sql`: `begin;`, pgTAP in `extensions`, `select plan(n);`,
fixtures, `select * from finish();`, `rollback;`. Use fixed UUIDs. Stock is added only through
`stock_movements`. Do not insert or update `site_settings` in either file, except in C7: every other
test must use the row the migration created. Clients may not execute `post_counter_sale`,
`decrement_order_stock` or `fulfil_reservation`, so call them after `set local role service_role`.

**`default_rows.test.sql`.** D1-D4 read the migrated rows. Only D5 adds rows:
- D1: `site_settings` has exactly one row, with the id above, and `allow_negative_stock` is false.
- D2: `payment_methods` holds exactly the four `(code, active)` pairs (`results_eq`, ordered by code).
- D3: the pages with `is_system = true` are exactly the three archived ones, each with `published` and
  `show_in_footer` true and the archived `sort_order`.
- D4: `store_settings` holds exactly the five `(key, value)` pairs. This also proves that the first
  shop's contact values are absent.
- D5: a counter sale paid in cash posts. Add a user, a product and a variant, and give the variant 5
  in stock through an `opening_balance` movement. Then, as `service_role`, call
  `post_counter_sale(jsonb, text, uuid)` once for one unit, and check that the returned `status` is
  `posted`. Read the function in `20261130061537_remote_schema.sql` for the payload keys.

**`reservations.test.sql`.** Fixtures: staff and customer users (set the staff role the way
`on_hand_insert_guard.test.sql` does), one product, and the variants each test needs. Insert the
reservations as `postgres`:
- C1: with 1 on hand and an active reservation of 3, `product_variant_availability` gives reserved 3,
  available 0, deficit 2.
- C2: with 5 on hand, an active reservation of 1 without an `expires_at`, and a reservation of 2 with
  status `active` whose `expires_at` is in the past, it gives reserved 1 and available 4. The expired
  reservation does not count.
- C3: `reservations_view.effective_status` is `expired` for that past one, while `status` stays
  `active`. It is `active` for C2's reservation without an `expires_at`, and for one whose
  `expires_at` is in the future. Put that one on a variant no other test uses.
- C4: `product_variant_public_availability` has exactly the columns `variant_id`, `product_id` and
  `available_quantity`. Both `anon` and `authenticated` can read it: check that it returns C2's
  quantity for each role, not only that the grant exists.
- C5: selecting from `product_variant_availability` as `anon` and as `authenticated` (two assertions)
  fails with `42501`, and neither role has `SELECT` on any of its columns
  (`has_any_column_privilege`). As `service_role`, the select works.
- C6: `reservations_view` has `security_invoker=true` in `reloptions`. Staff see the fixture
  reservations; a signed-in customer sees none; `anon` gets `42501`.
- C7: `site_settings.allow_negative_stock` and `stock_movements.negative_stock_override` are each
  `boolean`, `not null`, default `false` (`col_type_is`, `col_not_null`, `col_default_is`). A movement
  that would take stock below zero fails with `ST001`. Use the reason `manual_adjustment`, because
  `online_sale` has its own check first. Then, with `allow_negative_stock` set to true by an `update`,
  the same movement is accepted and its `negative_stock_override` is true. Set the flag back to false
  before any later test.
- C8: `decrement_order_stock`, with 5 on hand and 4 reserved, refuses an order for 3 with `ST014`,
  writes no movement for that order and leaves `on_hand` at 5. An order for 1 is accepted: `on_hand`
  is 4, with exactly one `online_sale` movement of -1 for that order.
- C9: `fulfil_reservation` with a shortfall fails with `ST015`; the reservation stays `active` and no
  movement refers to it. With the full payment, its status becomes `fulfilled`, with exactly one
  `counter_sale` movement whose `reference_type` is `reservation` and whose quantity is the reserved
  quantity, negated.

One assertion may cover several values (`results_eq`). Never weaken one to make it pass: if the database
behaves differently, report it as a finding.

## 3. Move the frozen assertions out of seven store tests

In `artifacts/store/src/__tests__/`: `allow-negative-stock.test.ts` and
`m2c-reservations-{availability-view,effective-status,fulfilment,order,public-grant,view-security}.test.ts`.

- Remove each `expect(…)` on `schemaSql`, each line that reads that file, and `schemaSqlPath`. Keep
  every `it` block and every assertion on a migration file unchanged.
- In `view-security`, the two `schemaRaw` assertions are about the explaining comment, which is in the
  SQL file but not in the database. Keep both, but set `schemaRaw` to the raw text (not lower-cased) of
  `supabase/archive/pre-baseline/migrations/20261105200000_m2c_view_security.sql`, and rename it
  `migrationRaw`.
- Rename only these three `it` titles, because they would become false:
  - fulfilment: `verifies the SQL migration for fulfil_reservation and ST015`
  - public-grant: `verifies DDL grant and revoke declarations in the migrations`
  - view-security: `verifies DDL security_invoker = true in the migration`
- Line 12 of `view-security` (in the header comment) also names `supabase/schema.sql`. Correct it: the
  migration sets the option, and `supabase/tests/reservations.test.sql` checks the built database.
- `git grep -n "pre-baseline/schema.sql" -- artifacts` must then print nothing. Record that.

## Notes

Append "S3a round 3, part 10" to `docs/audits/reproducible-database-notes.md`, directly before
"## Still to do in S3a". Leave the rest of the file unchanged. It says:
- what changed, and a table with every removed assertion (file, exact text) and the pgTAP assertion
  that replaces it. Where a removed assertion only checked that a `create …` line was present, its
  replacement must use the object. Say so if any removed assertion has no replacement;
- the three renamed titles, old and new, and the two comment assertions that now read a different file;
- the proofs below, the real command output, every deviation, and **Blocked / Assumptions / Not
  verified**. Do not retype or summarise output: paste it. Output too long to paste may be cut, if you
  say where.

## Proofs

Before applying the migration, run both new files through `psql` and record every `not ok` line and
error. Without the rows, D1-D5 and C7's `negative_stock_override` check fail, and so does the refusal
in C8. A failed statement outside a pgTAP function can abort the rest of a file: if so, say where it
stopped. Then run `migration up` once, and run both files again. They must pass completely.

After that, prove each new pgTAP assertion can fail. Insert each mutation straight after the file's
`begin;` and run the whole file through `psql`. A mutation that rewrites a function or view must raise
an error when its `replace()` changes nothing. Record each mutation's **SQL** and every `not ok` line it
causes. Keep mutated copies in the operating system's temporary directory. Use as few mutations as you
can, but every assertion must fail under at least one. List any that no mutation can break, with the
reason. Do not change an assertion to fit a result.

Also prove that existing rows are kept. Inside `begin; … rollback;`, set `payment_methods.active =
false` for `card` and `store_settings.value = '7'` for `low_stock_threshold`, and delete the `returns`
page. Run the migration's inserts, then show that the first two kept their changed values and that the
`returns` page is back.

## Definition of done

- `pnpm run typecheck`, `pnpm test:unit`, `pnpm run audit:invariants:strict` and
  `pnpm exec supabase test db` pass. Record the file and test counts of the two test runs: 7 pgTAP
  files, and the same 805 unit tests in 79 files. Run them one at a time: the machine has little free
  memory. `pnpm run docs:index` has been run after the notes were written.
- Three commits: items 1 and 2 together, item 3, then the notes. Each ends with exactly one trailer
  naming the model that did the work; do not use a Claude co-author line.
- Integration and E2E tests do not run here. Do not say they passed, or that CI proves any of this.
